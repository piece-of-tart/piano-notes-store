package market

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"io"
	"mime"
	"net/http"
	"time"

	"piano/contracts"
)

type salesControl struct {
	Paused            bool `json:"paused"`
	SimulationEnabled bool `json:"simulationEnabled"`
}

func (s *Server) adminSales(w http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	ctx := r.Context()
	if r.Method != http.MethodPost {
		paused, err := s.SalesPaused(ctx)
		return salesControl{paused, s.SimulationEnabled()}, err
	}
	var input struct {
		Paused         *bool `json:"paused"`
		PreviousPaused *bool `json:"previousPaused"`
	}
	if err := readJSON(w, r, &input); err != nil {
		return nil, err
	}
	if input.Paused == nil || input.PreviousPaused == nil {
		return nil, invalid("Укажите новое и предыдущее состояние продаж")
	}
	err := s.changeSales(ctx, u.ID, *input.Paused, input.PreviousPaused)
	return salesControl{*input.Paused, s.SimulationEnabled()}, err
}

// Web and CLI mutations share the checkout lock and the audit log. Only the
// CLI can request an unconditional change.
func (s *Server) changeSales(ctx context.Context, actor string, paused bool, expected *bool) error {
	return transaction(ctx, s.db, func(tx *sql.Tx) error {
		if actor != "" {
			if err := lockRole(ctx, tx, actor, "admin"); err != nil {
				return err
			}
		}
		var current bool
		if err := tx.QueryRowContext(ctx, readPause+" FOR UPDATE").Scan(&current); err != nil {
			return err
		}
		if expected != nil && *expected != current {
			return conflict
		}
		if current == paused {
			return nil
		}
		if _, err := tx.ExecContext(ctx, "UPDATE market_settings SET sales_paused=$1 WHERE singleton", paused); err != nil {
			return err
		}
		action, detail := "sales.resume", "Снята ручная пауза продаж."
		if paused {
			action, detail = "sales.pause", "Создание новых заказов приостановлено."
		}
		return recordAdminEvent(ctx, tx, actor, action, "sales", detail)
	})
}

// Only the API injects the same comparison used by the operator CLI. Worker
// and seed builds do not depend on the register reader.
type reconcileRegister func(context.Context, *sql.DB, time.Time, time.Time, io.Reader) (contracts.Reconciliation, error)

const maxRegisterBytes = 2 << 20

func (s *Server) adminReconcile(compare reconcileRegister) endpoint {
	return func(w http.ResponseWriter, r *http.Request, actor *contracts.User) (any, error) {
		from, until, err := adminPeriod(r)
		if err != nil {
			return nil, err
		}
		kind, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
		if err != nil || kind != "text/csv" {
			return nil, failure{http.StatusUnsupportedMediaType, "Загрузите файл в формате CSV"}
		}
		data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxRegisterBytes))
		var tooLong *http.MaxBytesError
		if errors.As(err, &tooLong) {
			return nil, failure{http.StatusRequestEntityTooLarge, "Размер CSV превышает 2 МиБ"}
		}
		if err != nil {
			return nil, invalid("Не удалось прочитать файл")
		}
		// Do not return financial data if access was revoked during the upload.
		current, err := s.lookupSession(r)
		if err != nil {
			return nil, err
		}
		if current == nil || current.ID != actor.ID || current.Role != "admin" {
			return nil, forbidden
		}
		report, err := compare(r.Context(), s.db, from, until, bytes.NewReader(data))
		var inputErr contracts.InvalidRegister
		if errors.As(err, &inputErr) {
			return nil, invalid(inputErr.Error())
		}
		return report, err
	}
}
