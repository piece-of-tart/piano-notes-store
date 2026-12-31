//go:build integration

package market

import (
	"context"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"piano/contracts"
	"piano/internal/reconcile"
)

func TestAdminOrders(t *testing.T) {
	f := openFixture(t)
	adminReportFixture(t, f)
	_, cookie := adminFixture(t, f, "operator@example.org")
	if _, err := f.db.ExecContext(t.Context(), `
		INSERT INTO orders(id,buyer_id,seller_id,score_id,amount,currency,status,created_at)
			SELECT 'try-'||lpad(n::text,2,'0'),'reader','author','piece-1',901,'RUB','failed','2026-03-01 00:00Z'
			FROM generate_series(1,21) n;
		INSERT INTO orders(id,buyer_id,seller_id,score_id,amount,currency,status,created_at)
			VALUES ('purchase','second','author','piece-2',902,'RUB','paid','2026-03-02 00:00Z');
		INSERT INTO purchases(buyer_id,score_id,order_id,purchased_at)
			VALUES ('second','piece-2','purchase','2026-03-03 02:05Z')`); err != nil {
		t.Fatal(err)
	}
	list := func(query string) adminList[adminOrder] {
		t.Helper()
		return decode[adminList[adminOrder]](t, f.request(t, "GET", "admin/orders?"+query, "", cookie, 200))
	}
	first, second, empty := list(""), list("page=2"), list("page=3")
	if first.Total != 22 || first.Page != 1 || len(first.Items) != 20 ||
		second.Total != 22 || second.Page != 2 || len(second.Items) != 2 ||
		empty.Total != 22 || empty.Items == nil || len(empty.Items) != 0 {
		t.Fatalf("incorrect pagination: %+v %+v %+v", first, second, empty)
	}
	paid := adminOrder{ID: "purchase", ScoreID: "piece-2", Title: "Prelude 2", Composer: "Tutor",
		BuyerEmail: "second@example.org", SellerEmail: "author@example.org", Amount: 902, Currency: "RUB",
		Status: "paid", CreatedAt: "2026-03-02T00:00:00Z", PaidAt: "2026-03-03T02:05:00Z"}
	if first.Items[0] != paid {
		t.Fatalf("wrong order details: %+v", first.Items[0])
	}
	for i, item := range append(first.Items[1:], second.Items...) {
		if item.ID != fmt.Sprintf("try-%02d", 21-i) || item.PaidAt != "" {
			t.Fatalf("unstable ordering at %d: %+v", i, item)
		}
	}
	for q, count := range map[string]int{
		"PURCHASE": 1, "second@": 1, "author@": 22, "Publisher": 22, "listener": 21,
		"prelude 2": 1, "piece-1": 21, "%": 0, "_": 0,
	} {
		if got := list("q=" + url.QueryEscape(q)); got.Total != count {
			t.Errorf("query %q returned %d results, want %d", q, got.Total, count)
		}
	}
	period := "from=2026-03-01T00:00:00Z&until=2026-03-02T00:00:00Z"
	if got := list(period + "&status=failed&q=reader"); got.Total != 21 {
		t.Errorf("wrong created period: %+v", got)
	}
	if got := list(period + "&status=paid"); got.Total != 0 {
		t.Errorf("included exclusive upper bound: %+v", got)
	}
	for _, query := range []string{"status=new", "status=pending&status=paid", "page=0", "from=", "until=2026-03-01T00:00:00Z"} {
		f.request(t, "GET", "admin/orders?"+query, "", cookie, 400)
	}
}

func TestAdminOrderAccess(t *testing.T) {
	f := openFixture(t)
	check := func(actor *contracts.User, cookie *http.Cookie, status int) {
		t.Helper()
		const analytics = "admin/analytics?from=2026-03-01T00:00:00Z&until=2026-03-02T00:00:00Z"
		adminRequest(t, f, "GET", "admin/orders", "", actor, cookie, status)
		adminRequest(t, f, "GET", analytics, "", actor, cookie, status)
		adminRequest(t, f, "POST", "admin/orders/unknown/cancel", `{"reason":"cancel"}`, actor, cookie, status)
	}
	check(nil, nil, 401)
	for _, role := range []string{"buyer", "seller", "moderator"} {
		user, cookie := f.as(t, role)
		check(user, cookie, 403)
	}
	_, session := adminFixture(t, f, "operator@example.org")
	check(&contracts.User{ID: "stale"}, session, 409)
	f.request(t, "POST", "admin/orders/unknown/cancel", `{"reason":"cancel"}`, session, 409)
}

func TestAdminCancelOrder(t *testing.T) {
	f := openFixture(t)
	adminReportFixture(t, f)
	admin, session := adminFixture(t, f, "operator@example.org")
	_, buyer := f.as(t, "buyer")
	const checkout = `{"scoreId":"piece-1","key":"first"}`
	order := decode[contracts.Order](t, f.request(t, "POST", "orders", checkout, buyer, 200))
	cancel := func(id, body string, status int) *httptest.ResponseRecorder {
		t.Helper()
		return adminRequest(t, f, "POST", "admin/orders/"+id+"/cancel", body, admin, session, status)
	}
	reason := strings.Repeat("я", 300)
	body := `{"reason":"` + reason + `"}`
	cancel("missing", body, 404)
	for _, bad := range []string{`{}`, `{"reason":null}`, `{"reason":"  "}`, `{"reason":"a\u0000"}`,
		`{"reason":"test","status":"paid"}`, `{"reason":"` + reason + `я"}`} {
		cancel(order.ID, bad, 400)
	}
	disabled := &fixture{Server: New(f.db, f.store, ""), mux: http.NewServeMux()}
	disabled.Routes(disabled.mux, reconcile.Compare)
	adminRequest(t, disabled, "POST", "admin/orders/"+order.ID+"/cancel", body, admin, session, 503)

	// A failed audit insert must roll back cancellation too.
	if _, err := f.db.ExecContext(t.Context(), `
		ALTER TABLE admin_events ADD CONSTRAINT test_audit_failure CHECK (detail<>'fail')`); err != nil {
		t.Fatal(err)
	}
	cancel(order.ID, `{"reason":"fail"}`, 500)
	got := decode[adminOrder](t, cancel(order.ID, body, 200))
	if got.ID != order.ID || got.Status != "cancelled" || got.PaidAt != "" || got.Amount != order.Amount ||
		got.ScoreID != order.ScoreID || got.BuyerEmail != "buyer@example.org" || got.SellerEmail != "author@example.org" {
		t.Fatalf("unexpected result: %+v", got)
	}
	cancel(order.ID, body, 409)
	var count int
	var actor, detail string
	if err := f.db.QueryRowContext(t.Context(), `
		SELECT count(*),min(actor_id),min(detail) FROM admin_events WHERE action='order.cancel' AND target=$1`,
		order.ID).Scan(&count, &actor, &detail); err != nil || count != 1 || actor != admin.ID || detail != reason {
		t.Fatal("cancellation audit", count, actor, detail, err)
	}
	// A late signed payment and checkout retry both preserve the terminal status.
	for _, response := range []*httptest.ResponseRecorder{
		f.request(t, "POST", "orders/"+order.ID+"/simulate", `{"status":"paid"}`, buyer, 200),
		f.request(t, "POST", "orders", checkout, buyer, 200),
	} {
		if replay := decode[contracts.Order](t, response); replay.ID != order.ID || replay.Status != "cancelled" {
			t.Fatalf("cancelled order reopened: %+v", replay)
		}
	}
	if items := decode[[]contracts.Score](t, f.request(t, "GET", "library", "", buyer, 200)); len(items) != 0 {
		t.Fatal("cancellation granted access", items)
	}
	for _, status := range []string{"failed", "paid"} {
		next := decode[contracts.Order](t, f.request(t, "POST", "orders", `{"scoreId":"piece-1","key":"`+status+`"}`, buyer, 200))
		f.request(t, "POST", "orders/"+next.ID+"/simulate", `{"status":"`+status+`"}`, buyer, 200)
		cancel(next.ID, body, 409)
	}
	if items := decode[[]contracts.Score](t, f.request(t, "GET", "library", "", buyer, 200)); len(items) != 1 || items[0].ID != order.ScoreID {
		t.Fatal("lost purchased edition", items)
	}
}

func TestAdminCancellationRacesPayment(t *testing.T) {
	f := openFixture(t)
	adminReportFixture(t, f)
	admin, session := adminFixture(t, f, "operator@example.org")
	_, buyer := f.as(t, "buyer")
	for i, paymentFirst := range []bool{false, true} {
		t.Run(fmt.Sprintf("paymentFirst=%t", paymentFirst), func(t *testing.T) {
			ctx, stop := context.WithTimeout(t.Context(), 10*time.Second)
			defer stop()
			order := decode[contracts.Order](t, f.request(t, "POST", "orders",
				fmt.Sprintf(`{"scoreId":"piece-%d","key":"pay-%d"}`, i+1, i), buyer, 200))

			// Hold the row until the first HTTP handler actually waits on it.
			tx, err := f.db.BeginTx(ctx, nil)
			if err != nil {
				t.Fatal(err)
			}
			defer tx.Rollback()
			var pid int
			if err := tx.QueryRowContext(ctx, "SELECT pg_backend_pid() FROM orders WHERE id=$1 FOR UPDATE", order.ID).Scan(&pid); err != nil {
				t.Fatal(err)
			}
			start := func(payment bool) <-chan int {
				done := make(chan int, 1)
				req := httptest.NewRequestWithContext(ctx, "POST", "/api/orders/"+order.ID+"/simulate", strings.NewReader(`{"status":"paid"}`))
				if payment {
					req.AddCookie(buyer)
				} else {
					req = httptest.NewRequestWithContext(ctx, "POST", "/api/admin/orders/"+order.ID+"/cancel", strings.NewReader(`{"reason":"test"}`))
					req.AddCookie(session)
					req.Header.Set("X-Piano-Account", admin.ID)
				}
				go func() {
					w := httptest.NewRecorder()
					f.mux.ServeHTTP(w, req)
					done <- w.Code
				}()
				return done
			}
			first := start(paymentFirst)
			for {
				var waiting bool
				if err := f.db.QueryRowContext(ctx, `
					SELECT EXISTS(SELECT FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid)))`, pid).Scan(&waiting); err != nil {
					t.Fatal(err)
				}
				if waiting {
					break
				}
				select {
				case code := <-first:
					t.Fatalf("handler did not wait for order lock: HTTP %d", code)
				case <-time.After(10 * time.Millisecond):
				}
			}
			second := start(!paymentFirst)
			if err := tx.Commit(); err != nil {
				t.Fatal(err)
			}
			code1, code2 := <-first, <-second
			var status string
			var purchases, cancellations int
			if err := f.db.QueryRowContext(ctx, `
				SELECT status, (SELECT count(*) FROM purchases WHERE order_id=o.id),
					(SELECT count(*) FROM admin_events WHERE action='order.cancel' AND target=o.id)
				FROM orders o WHERE id=$1`, order.ID).Scan(&status, &purchases, &cancellations); err != nil {
				t.Fatal(err)
			}
			if code1 != 200 || paymentFirst && (code2 != 409 || status != "paid" || purchases != 1 || cancellations != 0) ||
				!paymentFirst && (code2 != 200 || status != "cancelled" || purchases != 0 || cancellations != 1) {
				t.Fatalf("HTTP %d/%d, status %s, purchases %d, cancellations %d", code1, code2, status, purchases, cancellations)
			}
		})
	}
}
