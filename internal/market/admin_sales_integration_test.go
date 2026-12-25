//go:build integration

package market

import (
	"net/http/httptest"
	"strings"
	"testing"

	"piano/contracts"
)

func TestAdminAuthorization(t *testing.T) {
	f := openFixture(t)
	admin, cookie := adminFixture(t, f, "owner@example.org")
	_, moderator := f.as(t, "moderator")
	for _, path := range []string{"users", "orders", "sales", "events", "analytics"} {
		f.request(t, "GET", "admin/"+path, "", nil, 401)
		f.request(t, "GET", "admin/"+path, "", moderator, 403)
	}
	for _, path := range []string{"users/other", "orders/order/cancel", "sales", "reconcile"} {
		f.request(t, "POST", "admin/"+path, "", nil, 401)
		f.request(t, "POST", "admin/"+path, "", moderator, 403)
		f.request(t, "POST", "admin/"+path, "", cookie, 409)
		stale := contracts.User{ID: "previous"}
		adminRequest(t, f, "POST", "admin/"+path, "", &stale, cookie, 409)
		req := httptest.NewRequest("POST", "/api/admin/"+path, nil)
		req.AddCookie(cookie)
		req.Header.Set("X-Piano-Account", admin.ID)
		req.Header.Set("Origin", "https://other.example.org")
		w := httptest.NewRecorder()
		f.mux.ServeHTTP(w, req)
		if w.Code != 403 {
			t.Errorf("%s cross-origin status %d", path, w.Code)
		}
	}
}

func TestAdminSalesAndAudit(t *testing.T) {
	f := openFixture(t)
	ctx := t.Context()
	admin, cookie := adminFixture(t, f, "owner@example.org")
	change := func(body string, status int) *httptest.ResponseRecorder {
		return adminRequest(t, f, "POST", "admin/sales", body, admin, cookie, status)
	}
	if got := decode[salesControl](t, f.request(t, "GET", "admin/sales", "", cookie, 200)); got.Paused || !got.SimulationEnabled {
		t.Fatal(got)
	}
	const pause = `{"paused":true,"previousPaused":false}`
	change(`{"paused":true}`, 400)
	change(`{"paused":null,"previousPaused":false}`, 400)
	if got := decode[salesControl](t, change(pause, 200)); !got.Paused {
		t.Fatal(got)
	}
	change(pause, 409)
	if paused, err := f.SalesPaused(ctx); err != nil || !paused {
		t.Fatal(paused, err)
	}
	if err := f.SetSalesPaused(ctx, false); err != nil {
		t.Fatal(err)
	}
	if err := f.SetSalesPaused(ctx, false); err != nil {
		t.Fatal(err)
	}
	type audit struct {
		Items []adminEvent
		Total int
	}
	events := decode[audit](t, f.request(t, "GET", "admin/events", "", cookie, 200))
	if events.Total != 3 || len(events.Items) != 3 || events.Items[0].Actor != "CLI" || events.Items[0].Action != "sales.resume" ||
		events.Items[1].Actor != admin.Email || events.Items[1].Action != "sales.pause" || events.Items[2].Action != "account.update" {
		t.Fatal(events)
	}
	// Simulate failure writing the audit trail: no unrecorded pause can commit.
	if _, err := f.db.ExecContext(ctx, "ALTER TABLE admin_events ADD CHECK(action <> 'sales.pause') NOT VALID"); err != nil {
		t.Fatal(err)
	}
	change(pause, 500)
	if paused, err := f.SalesPaused(ctx); err != nil || paused {
		t.Fatal(paused, err)
	}
}

func TestAdminReconcile(t *testing.T) {
	f := openFixture(t)
	admin, cookie := adminFixture(t, f, "owner@example.org")
	const path = "/api/admin/reconcile?from=2026-03-01T00:00:00Z&until=2026-03-02T00:00:00Z"
	upload := func(kind, body string, status int) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest("POST", path, strings.NewReader(body))
		req.Header.Set("Content-Type", kind)
		req.Header.Set("X-Piano-Account", admin.ID)
		req.AddCookie(cookie)
		w := httptest.NewRecorder()
		f.mux.ServeHTTP(w, req)
		if w.Code != status || w.Header().Get("Cache-Control") != "no-store" || strings.Contains(w.Body.String(), "private") {
			t.Fatalf("unexpected register response %d %s", w.Code, w.Body.String())
		}
		return w
	}
	const header = "order_id,amount,currency\n"
	upload("application/json", header, 415)
	upload("text/csv", strings.Repeat("a", maxRegisterBytes+1), 413)
	upload("text/csv", "private", 400)
	upload("text/csv", header+"private,1,RUB", 400)
	if report := decode[contracts.Reconciliation](t, upload("text/csv; charset=utf-8", header, 200)); !report.OK() {
		t.Fatal(report)
	}
	adminReportFixture(t, f)
	const id = "7f3279d5-af4a-48a6-a2ed-4001ad79be65"
	if _, err := f.db.ExecContext(t.Context(), `WITH sale AS (
		INSERT INTO orders(id,buyer_id,seller_id,score_id,amount,currency,status)
		VALUES($1,'reader','author','piece-1',12575,'RUB','paid') RETURNING *
	) INSERT INTO purchases(buyer_id,score_id,order_id,purchased_at)
	SELECT buyer_id, score_id, id, '2026-03-01 00:00Z' FROM sale`, id); err != nil {
		t.Fatal(err)
	}
	diff := decode[contracts.Reconciliation](t, upload("text/csv", header+id+",1,private", 200))
	if diff.OK() || len(diff.Issues) != 2 || diff.Issues[0].Row != 2 {
		t.Fatal(diff)
	}
	if report := decode[contracts.Reconciliation](t, upload("text/csv", header+id+",12575,RUB", 200)); !report.OK() || report.Matched != 1 {
		t.Fatal(report)
	}
}

// A deterministic gap between the HTTP session check and reading the payload.
type revokeAtRead struct {
	*strings.Reader
	revoke func()
}

func (r *revokeAtRead) Read(p []byte) (int, error) {
	if r.revoke != nil {
		r.revoke()
		r.revoke = nil
	}
	return r.Reader.Read(p)
}

func TestAdminRevokeDuringUpload(t *testing.T) {
	f := openFixture(t)
	adminFixture(t, f, "other@example.org")
	admin, cookie := adminFixture(t, f, "owner@example.org")
	revoke := func() {
		if err := f.Grant(t.Context(), admin.Email, "buyer"); err != nil {
			t.Fatal(err)
		}
	}
	post := func(path, kind, body string) {
		t.Helper()
		reader := &revokeAtRead{strings.NewReader(body), revoke}
		req := httptest.NewRequest("POST", "/api/"+path, reader)
		req.Header.Set("Content-Type", kind)
		req.Header.Set("X-Piano-Account", admin.ID)
		req.AddCookie(cookie)
		w := httptest.NewRecorder()
		f.mux.ServeHTTP(w, req)
		if reader.revoke != nil || w.Code != 403 {
			t.Fatalf("%s: %d %s", path, w.Code, w.Body.String())
		}
	}
	post("admin/reconcile?from=2026-03-01T00:00:00Z&until=2026-03-02T00:00:00Z", "text/csv", "order_id,amount,currency\n")
	if err := f.Grant(t.Context(), admin.Email, "moderator"); err != nil {
		t.Fatal(err)
	}
	res := f.request(t, "POST", "login", `{"email":"owner@example.org","password":"test-password"}`, nil, 200)
	cookie = res.Result().Cookies()[0]
	post("editorial/scores/missing", "application/json", `{"cover":2,"previousCover":1}`)
}
