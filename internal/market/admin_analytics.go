package market

import (
	"encoding/json"
	"net/http"

	"piano/contracts"
)

// Use a single statement snapshot. An order belongs to its creation period,
// but its revenue belongs to the UTC day when access was granted. Retries of
// the same payment must never count as additional sales.
const adminAnalyticsQuery = `
	WITH created AS (
		SELECT count(*) AS total,
			count(*) FILTER (WHERE status='pending') AS pending,
			count(*) FILTER (WHERE status='cancelled') AS cancelled
		FROM orders WHERE created_at>=$1 AND created_at<$2
	), paid AS (
		SELECT o.score_id, o.buyer_id, o.amount,
			date_trunc('day',p.purchased_at AT TIME ZONE 'UTC') AS day
		FROM purchases p JOIN orders o ON o.id=p.order_id
		WHERE p.purchased_at>=$1 AND p.purchased_at<$2 AND o.status='paid' AND o.currency='RUB'
	), totals AS (
		SELECT COALESCE(sum(amount),0) AS gross, count(*) AS units, count(DISTINCT buyer_id) AS buyers FROM paid
	), leaders AS (
		SELECT score_id, count(*) AS units, sum(amount) AS gross FROM paid
		GROUP BY score_id ORDER BY gross DESC, units DESC, score_id LIMIT 5
	), daily AS (
		SELECT day, sum(amount) AS gross, count(*) AS units FROM paid GROUP BY day
	), calendar AS (
		SELECT generate_series(date_trunc('day',$1::timestamptz AT TIME ZONE 'UTC'),
			($2::timestamptz AT TIME ZONE 'UTC') - interval '1 microsecond', interval '1 day') AS day
	)
	SELECT totals.gross, totals.units, totals.buyers, created.total, created.pending, created.cancelled,
		(SELECT COALESCE(json_agg(json_build_object(
			'scoreId',l.score_id, 'title',s.title, 'units',l.units, 'gross',l.gross)
			ORDER BY l.gross DESC,l.units DESC,l.score_id),'[]')
			FROM leaders l JOIN scores s ON s.id=l.score_id),
		(SELECT COALESCE(json_agg(json_build_object(
			'date',to_char(c.day,'YYYY-MM-DD'), 'gross',COALESCE(d.gross,0), 'paid',COALESCE(d.units,0))
			ORDER BY c.day),'[]') FROM calendar c LEFT JOIN daily d USING(day))
	FROM totals CROSS JOIN created`

func (s *Server) adminAnalytics(_ http.ResponseWriter, r *http.Request, _ *contracts.User) (any, error) {
	from, until, err := adminPeriod(r)
	if err != nil {
		return nil, err
	}
	var result struct {
		Gross     int64           `json:"gross"`
		Paid      int             `json:"paid"`
		Buyers    int             `json:"buyers"`
		Created   int             `json:"created"`
		Pending   int             `json:"pending"`
		Cancelled int             `json:"cancelled"`
		Top       json.RawMessage `json:"top"`
		Days      json.RawMessage `json:"days"`
	}
	err = s.db.QueryRowContext(r.Context(), adminAnalyticsQuery, from, until).Scan(
		&result.Gross, &result.Paid, &result.Buyers, &result.Created,
		&result.Pending, &result.Cancelled, &result.Top, &result.Days)
	return result, err
}
