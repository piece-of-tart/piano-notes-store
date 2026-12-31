//go:build integration

package market

import (
	"fmt"
	"slices"
	"testing"

	"piano/contracts"
)

// Historical records use explicit UTC timestamps so the tests are independent
// of both the wall clock and the PostgreSQL session time zone.
func adminReportFixture(t *testing.T, f *fixture) {
	t.Helper()
	if _, err := f.db.ExecContext(t.Context(), `
		INSERT INTO users(id,email,name,password_hash,role) VALUES
			('author','author@example.org','Publisher','','seller'),
			('reader','reader@example.org','Listener','','buyer'),
			('second','second@example.org','Pianist','','buyer')`); err != nil {
		t.Fatal(err)
	}
	for i := 1; i <= 6; i++ {
		score := contracts.Score{ID: fmt.Sprintf("piece-%d", i), Title: fmt.Sprintf("Prelude %d", i), Composer: "Tutor",
			Level: 1, Cover: 1, Price: 12575, Pages: 1, DurationMs: 2000, PreviewMs: 500}
		if err := f.PublishDemo(t.Context(), "author", score, score.ID); err != nil {
			t.Fatal(err)
		}
	}
}

func TestAdminAnalytics(t *testing.T) {
	f := openFixture(t)
	adminReportFixture(t, f)
	_, cookie := adminFixture(t, f, "operator@example.org")
	// The first sale was ordered before the period. Another order was created
	// within the period but paid exactly at the exclusive upper boundary.
	if _, err := f.db.ExecContext(t.Context(), `
		INSERT INTO orders(id,buyer_id,seller_id,score_id,amount,currency,status,created_at) VALUES
			('early','reader','author','piece-1',12575,'RUB','paid','2026-02-27 21:00Z'),
			('late','second','author','piece-1',12575,'RUB','paid','2026-02-28 00:00Z'),
			('after','second','author','piece-2',25150,'RUB','paid','2026-03-01 09:00Z'),
			('open','second','author','piece-3',900,'RUB','pending','2026-03-01 09:00Z'),
			('cancel','second','author','piece-4',800,'RUB','cancelled','2026-03-01 09:00Z'),
			('fail','second','author','piece-5',700,'RUB','failed','2026-03-02 23:59:59.999999Z'),
			('future','second','author','piece-6',600,'RUB','cancelled','2026-03-03 00:00Z');
		INSERT INTO orders(id,buyer_id,seller_id,score_id,amount,currency,status,created_at)
			SELECT 'sale-'||n,'reader','author','piece-'||n,
				CASE WHEN n=2 THEN 25150 ELSE 1000 END,'RUB','paid','2026-02-28 00:00Z'
			FROM generate_series(2,6) n;
		INSERT INTO purchases(buyer_id,score_id,order_id,purchased_at)
			SELECT buyer_id, score_id, id, CASE id
				WHEN 'after' THEN '2026-03-03 00:00Z'::timestamptz
				WHEN 'late' THEN '2026-03-02 23:59:59.999999Z'::timestamptz
				ELSE '2026-02-28 00:00Z'::timestamptz END
			FROM orders WHERE status='paid';
		INSERT INTO payment_events(event_id,order_id,status) VALUES ('first','early','paid'),('retry','early','paid');
		UPDATE scores SET state='unlisted' WHERE id='piece-1'`); err != nil {
		t.Fatal(err)
	}

	type leader struct {
		ScoreID, Title string
		Units, Gross   int
	}
	type day struct {
		Date        string
		Gross, Paid int
	}
	type report struct {
		Gross, Paid, Buyers, Created, Pending, Cancelled int
		Top                                              []leader
		Days                                             []day
	}
	get := func(query string) report {
		t.Helper()
		return decode[report](t, f.request(t, "GET", "admin/analytics?"+query, "", cookie, 200))
	}
	got := get("from=2026-02-28T03:00:00%2B03:00&until=2026-03-03T00:00:00Z")
	if got.Gross != 54300 || got.Paid != 7 || got.Buyers != 2 || got.Created != 10 || got.Pending != 1 || got.Cancelled != 1 {
		t.Fatalf("unexpected totals: %+v", got)
	}
	if !slices.Equal(got.Top, []leader{
		{"piece-1", "Prelude 1", 2, 25150},
		{"piece-2", "Prelude 2", 1, 25150},
		{"piece-3", "Prelude 3", 1, 1000},
		{"piece-4", "Prelude 4", 1, 1000},
		{"piece-5", "Prelude 5", 1, 1000},
	}) {
		t.Fatalf("unexpected ranking: %+v", got.Top)
	}
	if !slices.Equal(got.Days, []day{{"2026-02-28", 41725, 6}, {"2026-03-01", 0, 0}, {"2026-03-02", 12575, 1}}) {
		t.Fatalf("unexpected UTC daily totals: %+v", got.Days)
	}
	empty := get("from=2026-03-04T22:30:00Z&until=2026-03-05T00:01:00Z")
	if empty.Top == nil || len(empty.Top) != 0 || empty.Paid != 0 || empty.Gross != 0 ||
		!slices.Equal(empty.Days, []day{{"2026-03-04", 0, 0}, {"2026-03-05", 0, 0}}) {
		t.Fatalf("unexpected empty period: %+v", empty)
	}
	for _, query := range []string{
		"", "from=2026-01-01T00:00:00Z", "from=invalid&until=2026-03-01T00:00:00Z",
		"from=2026-01-01T00:00:00Z&until=2026-01-01T00:00:00Z",
		"from=2026-01-01T00:00:00Z&until=2027-01-03T00:00:00Z",
	} {
		f.request(t, "GET", "admin/analytics?"+query, "", cookie, 400)
	}
}
