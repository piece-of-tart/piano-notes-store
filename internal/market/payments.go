package market

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"

	"piano/internal/checkout"
)

type testProvider struct{ key []byte }

type paymentEvent struct {
	EventID  string `json:"eventId"`
	OrderID  string `json:"orderId"`
	Amount   int    `json:"amount"`
	Currency string `json:"currency"`
	Status   string `json:"status"`
}

func (p testProvider) sign(payload []byte) string {
	mac := hmac.New(sha256.New, p.key)
	mac.Write(payload)
	return hex.EncodeToString(mac.Sum(nil))
}

func (p testProvider) verify(payload []byte, signature string) (paymentEvent, error) {
	var event paymentEvent
	if len(p.key) == 0 || !hmac.Equal([]byte(p.sign(payload)), []byte(signature)) {
		return event, failure{http.StatusUnauthorized, "Подпись уведомления не совпадает"}
	}
	if json.Unmarshal(payload, &event) != nil {
		return event, invalid(checkout.ErrNotification.Error())
	}
	if err := checkout.ValidateNotification(event.EventID, event.OrderID, event.Status); err != nil {
		return event, invalid(err.Error())
	}
	return event, nil
}

func (s *Server) webhook(w http.ResponseWriter, r *http.Request) {
	payload, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 32<<10))
	if err != nil {
		writeError(w, r, invalid("Проверьте размер уведомления"))
		return
	}
	if err = s.acceptPayment(r.Context(), payload, r.Header.Get("X-Signature")); err != nil {
		writeError(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (s *Server) acceptPayment(ctx context.Context, payload []byte, signature string) error {
	e, err := s.provider.verify(payload, signature)
	if err == nil {
		err = transaction(ctx, s.db, func(tx *sql.Tx) error { return recordPayment(ctx, tx, e) })
	}
	if err != nil {
		s.paymentErrors.Add(1)
	}
	return err
}

func recordPayment(ctx context.Context, tx *sql.Tx, e paymentEvent) error {
	var order checkout.Order
	if err := tx.QueryRowContext(ctx, `
		SELECT amount,currency,status FROM orders WHERE id=$1 FOR UPDATE`, e.OrderID).Scan(&order.Amount, &order.Currency, &order.Status); err != nil {
		return err
	}
	change, err := order.ApplyPayment(e.Amount, e.Currency, e.Status)
	if err != nil {
		return invalid(err.Error())
	}
	result, err := tx.ExecContext(ctx, `
		INSERT INTO payment_events(event_id,order_id,status) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
		e.EventID, e.OrderID, e.Status)
	if err != nil {
		return err
	}
	n, err := result.RowsAffected()
	if err != nil {
		return err
	}
	if n == 0 {
		var same bool
		if err = tx.QueryRowContext(ctx, "SELECT order_id=$2 AND status=$3 FROM payment_events WHERE event_id=$1",
			e.EventID, e.OrderID, e.Status).Scan(&same); err != nil {
			return err
		}
		if !same {
			return conflict
		}
		return nil
	}
	if change.Status == "" {
		return nil
	}
	if _, err = tx.ExecContext(ctx, "UPDATE orders SET status=$2 WHERE id=$1", e.OrderID, change.Status); err != nil {
		return err
	}
	if change.GrantPurchase {
		_, err = tx.ExecContext(ctx, `
			INSERT INTO purchases(buyer_id,score_id,order_id)
			SELECT buyer_id,score_id,id FROM orders WHERE id=$1`, e.OrderID)
	}
	return err
}
