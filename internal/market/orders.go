package market

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"piano/contracts"
	"piano/internal/checkout"
)

const orderSelect = `SELECT o.id,o.score_id,s.title,s.composer,s.arranger,s.excerpt,s.level,s.pages,
	o.amount,o.currency,o.status,o.created_at
	FROM orders o JOIN scores s ON s.id=o.score_id `

const readPause = "SELECT sales_paused FROM market_settings WHERE singleton"

// SetSalesPaused takes the same row lock as new checkouts in exclusive mode.
// When the update commits, no earlier checkout can still insert a new order.
func (s *Server) SetSalesPaused(ctx context.Context, paused bool) error {
	_, err := s.db.ExecContext(ctx, `
		INSERT INTO market_settings(singleton,sales_paused) VALUES (true,$1)
		ON CONFLICT (singleton) DO UPDATE SET sales_paused=EXCLUDED.sales_paused`, paused)
	return err
}

func (s *Server) SalesPaused(ctx context.Context) (bool, error) {
	var paused bool
	err := s.db.QueryRowContext(ctx, readPause).Scan(&paused)
	return paused, err
}

// PendingStats uses one database clock and one snapshot. The oldest age
// includes recent orders too, and is zero if no payments are outstanding.
func (s *Server) PendingStats(ctx context.Context, threshold time.Duration) (late int, oldestSeconds int64, err error) {
	err = s.db.QueryRowContext(ctx, `
		SELECT count(*) FILTER (WHERE created_at < now() - $1 * interval '1 second'),
		       greatest(0, floor(extract(epoch FROM now() - min(created_at))))::bigint
		FROM orders WHERE status='pending'`, threshold.Seconds()).Scan(&late, &oldestSeconds)
	return
}

func readOrder(row scanner) (contracts.Order, error) {
	var o contracts.Order
	var created time.Time
	err := row.Scan(&o.ID, &o.ScoreID, &o.Title, &o.Composer, &o.Arranger, &o.Excerpt, &o.Level, &o.Pages,
		&o.Amount, &o.Currency, &o.Status, &created)
	o.CreatedAt = created.UTC().Format(time.RFC3339)
	o.PaymentURL = "/checkout/" + o.ID
	return o, err
}

func (s *Server) sales(_ http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	return s.listOrders(r.Context(), "o.seller_id=$1 AND o.status='paid'", u.ID)
}

func (s *Server) orders(_ http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	return s.listOrders(r.Context(), "o.buyer_id=$1", u.ID)
}

func (s *Server) listOrders(ctx context.Context, filter, userID string) ([]contracts.Order, error) {
	rows, err := s.db.QueryContext(ctx, orderSelect+" WHERE "+filter+" ORDER BY o.created_at DESC, o.id DESC", userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []contracts.Order{}
	for rows.Next() {
		o, err := readOrder(rows)
		if err != nil {
			return nil, err
		}
		result = append(result, o)
	}
	return result, rows.Err()
}

func (s *Server) order(ctx context.Context, userID, id string) (contracts.Order, error) {
	return readOrder(s.db.QueryRowContext(ctx, orderSelect+" WHERE o.buyer_id=$1 AND o.id=$2", userID, id))
}

func (s *Server) getOrder(_ http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	return s.order(r.Context(), u.ID, r.PathValue("id"))
}

func (s *Server) createOrder(w http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	var input struct {
		ScoreID string `json:"scoreId"`
		Key     string `json:"key"`
	}
	if err := readJSON(w, r, &input); err != nil {
		return nil, err
	}
	p := checkout.Request{ScoreID: input.ScoreID, Key: input.Key}
	if err := p.Validate(); err != nil {
		return nil, invalid(err.Error())
	}
	ctx := r.Context()
	var id string
	err := transaction(ctx, s.db, func(tx *sql.Tx) error {
		// Serialize checkouts for this buyer only. Idempotency survives both
		// a retry of the same key and opening two tabs with different keys.
		if _, err := tx.ExecContext(ctx, "SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE", u.ID); err != nil {
			return err
		}
		var scoreID string
		err := tx.QueryRowContext(ctx, `
			SELECT o.id,o.score_id FROM order_keys k JOIN orders o ON o.id=k.order_id
			WHERE k.buyer_id=$1 AND k.idem_key=$2`, u.ID, p.Key).Scan(&id, &scoreID)
		if err == nil {
			if err := p.CheckRetry(scoreID); err != nil {
				return failure{http.StatusConflict, err.Error()}
			}
			return nil
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return err
		}

		var price int
		var seller string
		if err := tx.QueryRowContext(ctx, `
			SELECT s.price,w.seller_id FROM scores s JOIN works w ON w.id=s.work_id
			WHERE s.id=$1 AND s.state='published' FOR SHARE OF s`, p.ScoreID).Scan(&price, &seller); err != nil {
			return err
		}
		if err := checkout.CheckEdition(u.ID, seller, price); err != nil {
			return invalid(err.Error())
		}

		err = tx.QueryRowContext(ctx, `
			SELECT id FROM orders WHERE buyer_id=$1 AND score_id=$2 AND status IN ('pending','paid')
			FOR UPDATE`, u.ID, p.ScoreID).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			// Lock only for insertion. Retries, existing payments and downloads
			// never depend on the pause flag. Concurrent buyers share this lock.
			var paused bool
			if err := tx.QueryRowContext(ctx, readPause+" FOR SHARE").Scan(&paused); err != nil {
				return err
			}
			// Until there is a real provider, a deployment without the
			// simulator cannot accept a new payment. Existing orders survive.
			if !checkout.NewOrdersAllowed(paused, s.SimulationEnabled()) {
				return failure{http.StatusServiceUnavailable, "Приём новых заказов временно приостановлен. Попробуйте позже"}
			}
			err = tx.QueryRowContext(ctx, `
				INSERT INTO orders(buyer_id,seller_id,score_id,amount,currency,status)
				VALUES ($1,$2,$3,$4,'RUB','pending') RETURNING id`, u.ID, seller, p.ScoreID, price).Scan(&id)
		}
		if err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, "INSERT INTO order_keys(buyer_id,idem_key,order_id) VALUES ($1,$2,$3)", u.ID, p.Key, id)
		return err
	})
	if err != nil {
		return nil, err
	}
	return s.order(ctx, u.ID, id)
}

// simulate is the checkout screen of the local test provider. It can act only
// on the signed-in buyer's own order. The browser never supplies amounts.
func (s *Server) simulate(w http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	var p struct {
		Status string `json:"status"`
	}
	if err := readJSON(w, r, &p); err != nil {
		return nil, err
	}
	ctx := r.Context()
	o, err := s.order(ctx, u.ID, r.PathValue("id"))
	if err != nil {
		return nil, err
	}
	payload, err := json.Marshal(paymentEvent{EventID: randomID(), OrderID: o.ID, Amount: o.Amount, Currency: o.Currency, Status: p.Status})
	if err != nil {
		return nil, err
	}
	if err = s.acceptPayment(ctx, payload, s.provider.sign(payload)); err != nil {
		return nil, err
	}
	return s.order(ctx, u.ID, o.ID)
}
