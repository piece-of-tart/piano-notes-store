package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"time"

	"piano/internal/market"
	"piano/internal/platform"
	"piano/internal/reconcile"
)

type salesStatus struct {
	Paused bool `json:"paused"`
}

// The operator must be able to stop new orders even during an object
// storage outage. Neither command initializes a bucket or migrates the DB.
func operate(ctx context.Context, db *sql.DB, args []string, input io.Reader, output io.Writer) error {
	enc := json.NewEncoder(output)
	if args[0] == "sales" {
		if len(args) != 2 {
			return errors.New("sales pause | resume | status")
		}
		srv := market.New(db, nil, "")
		switch args[1] {
		case "pause", "resume":
			if err := srv.SetSalesPaused(ctx, args[1] == "pause"); err != nil {
				return err
			}
		case "status":
		default:
			return errors.New("sales pause | resume | status")
		}
		paused, err := srv.SalesPaused(ctx)
		if err != nil {
			return err
		}
		return enc.Encode(salesStatus{Paused: paused})
	}
	if len(args) != 3 {
		return errors.New("reconcile <from-RFC3339> <until-RFC3339> < orders.csv")
	}
	from, err1 := time.Parse(time.RFC3339, args[1])
	until, err2 := time.Parse(time.RFC3339, args[2])
	if err1 != nil || err2 != nil || !until.After(from) {
		return errors.New("укажите начало и конец интервала в RFC3339")
	}
	report, err := reconcile.Compare(ctx, db, from, until, input)
	if err != nil {
		return err
	}
	if err = enc.Encode(report); err != nil {
		return err
	}
	if !report.OK() {
		return errors.New("найдены расхождения с реестром")
	}
	return nil
}

func (a *app) salesStatus(w http.ResponseWriter, r *http.Request) {
	paused, err := a.server.SalesPaused(r.Context())
	if err != nil {
		problem(w, 503, "Не удалось проверить доступность заказов")
		return
	}
	jsonResponse(w, 200, salesStatus{Paused: paused})
}

func (a *app) metrics(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 3*time.Second)
	defer cancel()
	queued, failures, err := a.server.Metrics(ctx)
	late, oldest, statsErr := a.server.PendingStats(ctx, a.alertAfter)
	paused, salesErr := a.server.SalesPaused(ctx)
	if err != nil || statsErr != nil || salesErr != nil {
		problem(w, 503, "Метрики недоступны")
		return
	}
	pausedValue := 0
	if paused {
		pausedValue = 1
	}
	w.Header().Set("Content-Type", "text/plain; version=0.0.4")
	fmt.Fprintf(w, "piano_queued_jobs %d\npiano_payment_errors %d\npiano_sales_paused %d\npiano_overdue_orders %d\npiano_oldest_pending_seconds %d\n", queued, failures, pausedValue, late, oldest)
}

func pendingThreshold() (time.Duration, error) {
	t, err := time.ParseDuration(platform.Env("PENDING_ALERT_AFTER", "15m"))
	if err != nil || t < time.Second {
		return 0, errors.New("PENDING_ALERT_AFTER должен быть не меньше 1s")
	}
	return t, nil
}

// Emit a local alert when the first order is overdue and a recovery event
// after the backlog clears. Export current counts separately on /metrics.
func (a *app) watchOrders(ctx context.Context) {
	interval := min(30*time.Second, a.alertAfter)
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	overdue, unavailable := false, false
	for ctx.Err() == nil {
		query, cancel := context.WithTimeout(ctx, 3*time.Second)
		late, age, err := a.server.PendingStats(query, a.alertAfter)
		cancel()
		if ctx.Err() != nil {
			return
		}
		if err != nil {
			if !unavailable {
				slog.Warn("Не удалось проверить ожидающие заказы", "event", "order_monitor_down")
			}
			unavailable = true
		} else {
			if unavailable {
				slog.Info("Проверка заказов возобновлена", "event", "order_monitor_up")
			}
			unavailable = false
			if late > 0 && !overdue {
				slog.Warn("Задержка подтверждения оплаты", "event", "orders_overdue", "count", late, "oldest_seconds", age)
			} else if late == 0 && overdue {
				slog.Info("Задержанных заказов больше нет", "event", "orders_recovered")
			}
			overdue = late > 0
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}
