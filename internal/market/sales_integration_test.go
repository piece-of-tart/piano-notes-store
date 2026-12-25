//go:build integration

package market

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"piano/contracts"
	"piano/internal/reconcile"
)

// A checkout racing with an uncommitted pause must wait for the operator's
// transaction and then observe the new value. Check the actual lock wait
// rather than assuming a scheduler delay implies serialization.
func TestPauseWhileCheckingOut(t *testing.T) {
	f := openFixture(t)
	seller, _ := f.as(t, "seller")
	_, buyer := f.as(t, "buyer")
	v := contracts.Score{ID: "first", Title: "Prelude", Composer: "Tutor", Level: 1, Cover: 1, Price: 15000, Pages: 4, DurationMs: 32000, PreviewMs: 8000}
	if err := f.PublishDemo(t.Context(), seller.ID, v, v.ID); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	tx, err := f.db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	var pid int
	if err := tx.QueryRowContext(ctx, "UPDATE market_settings SET sales_paused=true RETURNING pg_backend_pid()").Scan(&pid); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequestWithContext(ctx, "POST", "/api/orders", strings.NewReader(`{"scoreId":"first","key":"racing"}`))
	req.AddCookie(buyer)
	result := make(chan int, 1)
	go func() {
		w := httptest.NewRecorder()
		f.mux.ServeHTTP(w, req)
		result <- w.Code
	}()
	for {
		var blocked bool
		err := f.db.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid)))", pid).Scan(&blocked)
		if err != nil {
			t.Fatal(err)
		}
		if blocked {
			break
		}
		select {
		case code := <-result:
			t.Fatalf("new checkout skipped pause lock: HTTP %d", code)
		case <-time.After(10 * time.Millisecond):
		}
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	if code := <-result; code != 503 {
		t.Fatalf("expected suspended checkout, got HTTP %d", code)
	}
}

// The CLI and HTTP handlers use distinct Server instances to ensure that the
// switch is shared through PostgreSQL and survives restarts.
func TestSalesPause(t *testing.T) {
	f := openFixture(t)
	ctx := t.Context()
	operator := New(f.db, f.store, "market-tests")
	if paused, err := operator.SalesPaused(ctx); err != nil || paused {
		t.Fatal(paused, err)
	}
	seller, sellerCookie := f.as(t, "seller")
	buyer, ck := f.as(t, "buyer")
	for _, id := range []string{"first", "second", "third"} {
		v := contracts.Score{ID: id, Title: "Prelude", Composer: "Tutor", Level: 1, Cover: 1, Price: 15000, Pages: 4, DurationMs: 32000, PreviewMs: 8000}
		if err := f.PublishDemo(ctx, seller.ID, v, id); err != nil {
			t.Fatal(err)
		}
	}
	const (
		firstBody  = `{"scoreId":"first","key":"first-key"}`
		secondBody = `{"scoreId":"second","key":"second-key"}`
		thirdBody  = `{"scoreId":"third","key":"third-key"}`
	)
	checkout := func(body string) contracts.Order {
		t.Helper()
		return decode[contracts.Order](t, f.request(t, "POST", "orders", body, ck, 200))
	}
	first, second := checkout(firstBody), checkout(secondBody)
	if _, err := f.db.ExecContext(ctx, `
		UPDATE orders SET created_at=now()-CASE WHEN id=$1 THEN interval '1 hour' ELSE interval '2 minutes' END`, first.ID); err != nil {
		t.Fatal(err)
	}
	assertStats := func(wantLate int, minAge, maxAge int64) {
		t.Helper()
		late, oldest, err := operator.PendingStats(ctx, 5*time.Minute)
		if err != nil || late != wantLate || oldest < minAge || oldest > maxAge {
			t.Fatalf("late=%d oldest=%d err=%v, expected late=%d oldest in [%d,%d]", late, oldest, err, wantLate, minAge, maxAge)
		}
	}
	assertStats(1, 3600, 3660)

	if err := operator.SetSalesPaused(ctx, true); err != nil {
		t.Fatal(err)
	}
	f.migrate(t)
	if _, err := f.Seed(ctx, buyer.Email, buyer.Name, "test-password", "buyer"); err != nil {
		t.Fatal(err)
	}
	if paused, err := f.SalesPaused(ctx); err != nil || !paused {
		t.Fatal(paused, err)
	}
	rejected := decode[map[string]string](t, f.request(t, "POST", "orders", thirdBody, ck, 503))
	if !strings.Contains(rejected["error"], "приостановлен") {
		t.Fatal(rejected)
	}
	if replay := checkout(firstBody); replay.ID != first.ID || replay.Status != "pending" {
		t.Fatal(replay)
	}
	if replay := checkout(`{"scoreId":"first","key":"another-tab"}`); replay.ID != first.ID {
		t.Fatal(replay)
	}

	// The provider can still deliver a delayed event, including duplicates.
	event, err := json.Marshal(paymentEvent{EventID: "deposit", OrderID: first.ID, Amount: first.Amount, Currency: first.Currency, Status: "paid"})
	if err != nil {
		t.Fatal(err)
	}
	for range 2 {
		req := httptest.NewRequest("POST", "/api/payments/webhook", bytes.NewReader(event))
		req.Header.Set("X-Signature", f.provider.sign(event))
		w := httptest.NewRecorder()
		f.mux.ServeHTTP(w, req)
		if w.Code != 200 {
			t.Fatal(w.Code, w.Body.String())
		}
	}
	assertStats(0, 120, 180)
	paid := decode[contracts.Order](t, f.request(t, "POST", "orders/"+second.ID+"/simulate", `{"status":"paid"}`, ck, 200))
	if paid.Status != "paid" {
		t.Fatal(paid)
	}
	assertStats(0, 0, 0)
	if replay := checkout(firstBody); replay.ID != first.ID || replay.Status != "paid" {
		t.Fatal(replay)
	}
	if _, full, err := f.Access(ctx, buyer, first.ScoreID); err != nil || !full {
		t.Fatal(full, err)
	}
	if library := decode[[]contracts.Score](t, f.request(t, "GET", "library", "", ck, 200)); len(library) != 2 {
		t.Fatal(library)
	}

	if err := operator.SetSalesPaused(ctx, false); err != nil {
		t.Fatal(err)
	}
	if paused, err := f.SalesPaused(ctx); err != nil || paused {
		t.Fatal(paused, err)
	}
	if o := checkout(thirdBody); o.Status != "pending" || o.ScoreID != "third" {
		t.Fatal(o)
	}
	if sales := decode[[]contracts.Order](t, f.request(t, "GET", "sales", "", sellerCookie, 200)); len(sales) != 2 {
		t.Fatal(sales)
	}
}

func TestCheckoutWithoutSimulator(t *testing.T) {
	f := openFixture(t)
	seller, _ := f.as(t, "seller")
	_, buyer := f.as(t, "buyer")
	for _, id := range []string{"before", "after"} {
		v := contracts.Score{ID: id, Title: "Title", Composer: "Author", Level: 1, Cover: 1, Price: 100, Pages: 1, DurationMs: 2000, PreviewMs: 500}
		if err := f.PublishDemo(t.Context(), seller.ID, v, id); err != nil {
			t.Fatal(err)
		}
	}
	const previous = `{"scoreId":"before","key":"existing"}`
	order := decode[contracts.Order](t, f.request(t, "POST", "orders", previous, buyer, 200))
	f.Server = New(f.db, f.store, "")
	f.mux = http.NewServeMux()
	f.Routes(f.mux, reconcile.Compare)
	if f.SimulationEnabled() {
		t.Fatal("unexpected demo checkout")
	}
	f.request(t, "POST", "orders", `{"scoreId":"after","key":"new"}`, buyer, 503)
	f.request(t, "POST", "orders/"+order.ID+"/simulate", `{"status":"paid"}`, buyer, 404)
	f.request(t, "POST", "payments/webhook", "{}", nil, 404)
	got := decode[contracts.Order](t, f.request(t, "POST", "orders", previous, buyer, 200))
	if got.ID != order.ID || got.Status != "pending" {
		t.Fatalf("existing order changed after disabling the provider: %+v", got)
	}
}
