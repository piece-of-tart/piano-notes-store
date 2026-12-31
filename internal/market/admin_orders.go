package market

import (
	"database/sql"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"piano/contracts"
)

// Keep customer contact details out of the public order and sales projections.
type adminOrder struct {
	ID          string `json:"id"`
	ScoreID     string `json:"scoreId"`
	Title       string `json:"title"`
	Composer    string `json:"composer"`
	BuyerEmail  string `json:"buyerEmail"`
	SellerEmail string `json:"sellerEmail"`
	Amount      int    `json:"amount"`
	Currency    string `json:"currency"`
	Status      string `json:"status"`
	CreatedAt   string `json:"createdAt"`
	PaidAt      string `json:"paidAt,omitempty"`
}

const adminOrderSource = ` FROM orders o
	JOIN scores s ON s.id=o.score_id
	JOIN users buyer ON buyer.id=o.buyer_id
	JOIN users seller ON seller.id=o.seller_id`

const adminOrderSelect = `SELECT o.id,o.score_id,s.title,s.composer,buyer.email,seller.email,
	o.amount,o.currency,o.status,o.created_at,p.purchased_at` + adminOrderSource + `
	LEFT JOIN purchases p ON p.order_id=o.id`

func readAdminOrder(row scanner) (adminOrder, error) {
	var order adminOrder
	var created time.Time
	var paid sql.NullTime
	err := row.Scan(&order.ID, &order.ScoreID, &order.Title, &order.Composer, &order.BuyerEmail,
		&order.SellerEmail, &order.Amount, &order.Currency, &order.Status, &created, &paid)
	order.CreatedAt = created.UTC().Format(time.RFC3339Nano)
	if paid.Valid {
		order.PaidAt = paid.Time.UTC().Format(time.RFC3339Nano)
	}
	return order, err
}

func (s *Server) adminOrders(_ http.ResponseWriter, r *http.Request, _ *contracts.User) (any, error) {
	q, page, err := adminPage(r)
	if err != nil {
		return nil, err
	}
	params := r.URL.Query()
	status := params.Get("status")
	if len(params["status"]) > 1 {
		return nil, invalid("Укажите один статус заказа")
	}
	switch status {
	case "", "pending", "paid", "failed", "cancelled":
	default:
		return nil, invalid("Неизвестный статус заказа")
	}
	var from, until *time.Time
	if params.Has("from") || params.Has("until") {
		start, end, err := adminPeriod(r)
		if err != nil {
			return nil, err
		}
		from, until = &start, &end
	}

	const filter = ` WHERE ($1::text='' OR o.status=$1)
		AND ($2::timestamptz IS NULL OR (o.created_at>=$2 AND o.created_at<$3))
		AND ($4::text='' OR strpos(lower(o.id),lower($4))>0 OR strpos(lower(o.score_id),lower($4))>0
			OR strpos(lower(buyer.email),lower($4))>0 OR strpos(lower(seller.email),lower($4))>0
			OR strpos(lower(buyer.name),lower($4))>0 OR strpos(lower(seller.name),lower($4))>0
			OR strpos(lower(s.title),lower($4))>0)`
	return readAdminPage(r.Context(), s.db, page, "SELECT count(*)"+adminOrderSource+filter,
		adminOrderSelect+filter+" ORDER BY o.created_at DESC,o.id DESC LIMIT $5 OFFSET $6",
		readAdminOrder, status, from, until, q)
}

func (s *Server) adminCancelOrder(w http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	var input struct {
		Reason string `json:"reason"`
	}
	if err := readJSON(w, r, &input); err != nil {
		return nil, err
	}
	reason := strings.TrimSpace(input.Reason)
	if reason == "" || utf8.RuneCountInString(reason) > 300 || strings.ContainsRune(reason, 0) {
		return nil, invalid("Укажите причину отмены до 300 символов")
	}
	ctx := r.Context()
	var result adminOrder
	err := s.staffTransaction(ctx, u, func(tx *sql.Tx) error {
		// recordPayment takes the same row lock before granting a purchase.
		order, err := readAdminOrder(tx.QueryRowContext(ctx, adminOrderSelect+`
			WHERE o.id=$1 FOR UPDATE OF o`, r.PathValue("id")))
		if err != nil {
			return err
		}
		if order.Status != "pending" {
			return conflict
		}
		if !s.SimulationEnabled() {
			return failure{http.StatusServiceUnavailable, "Для отмены заказа требуется подтверждение платёжного провайдера"}
		}
		if err := tx.QueryRowContext(ctx, `
			UPDATE orders SET status='cancelled' WHERE id=$1 RETURNING status`, order.ID).Scan(&order.Status); err != nil {
			return err
		}
		result = order
		return recordAdminEvent(ctx, tx, u.ID, "order.cancel", order.ID, reason)
	})
	return result, err
}
