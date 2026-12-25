//go:build integration

package market

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"piano/contracts"
)

func TestAdminBlockRacesCustomerWrites(t *testing.T) {
	f := openFixture(t)
	adminReportFixture(t, f)
	if _, err := f.db.ExecContext(t.Context(), "UPDATE scores SET price=0 WHERE id='piece-2'"); err != nil {
		t.Fatal(err)
	}
	for _, tc := range []struct{ name, path, body string }{
		{"checkout", "orders", `{"scoreId":"piece-1","key":"new"}`},
		{"add", "requests", `{"action":"add","title":"Study","artist":"Tutor","level":1}`},
		{"remove", "requests", `{"action":"remove","id":"previous"}`},
		{"correction", "scores/piece-2/corrections", `{"kind":"notation","page":1,"key":"report"}`},
	} {
		t.Run(tc.name, func(t *testing.T) {
			reg := f.request(t, "POST", "register", fmt.Sprintf(`{"email":"%s@example.org","password":"test-password"}`, tc.name), nil, 200)
			user := decode[contracts.User](t, reg)
			ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
			defer cancel()
			wantRequests := 0
			if tc.name == "remove" {
				wantRequests = 1
				if _, err := f.db.ExecContext(ctx, `
					INSERT INTO piece_requests(id,user_id,title,artist,title_key,artist_key,level)
					VALUES ('previous',$1,'Study','Tutor','study','tutor',1)`, user.ID); err != nil {
					t.Fatal(err)
				}
			}

			req := httptest.NewRequestWithContext(ctx, "POST", "/api/"+tc.path, strings.NewReader(tc.body))
			req.AddCookie(reg.Result().Cookies()[0])
			req.Header.Set("X-Piano-Account", user.ID)
			blockPendingWrite(t, f, req, user.ID)

			var unchanged bool
			if err := f.db.QueryRowContext(ctx, `
				SELECT NOT EXISTS(SELECT FROM orders WHERE buyer_id=$1)
					AND NOT EXISTS(SELECT FROM corrections WHERE reader_id=$1)
					AND (SELECT count(*) FROM piece_requests WHERE user_id=$1)=$2`,
				user.ID, wantRequests).Scan(&unchanged); err != nil || !unchanged {
				t.Fatalf("a write survived the account block: %v", err)
			}
		})
	}
}

func blockPendingWrite(t *testing.T, f *fixture, req *http.Request, userID string) {
	t.Helper()
	ctx := req.Context()
	// While the block is uncommitted the handler can authenticate
	// using the previous session, but cannot yet lock the user.
	tx, err := f.db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	var pid int
	if err := tx.QueryRowContext(ctx, "UPDATE users SET disabled=true WHERE id=$1 RETURNING pg_backend_pid()", userID).Scan(&pid); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM sessions WHERE user_id=$1", userID); err != nil {
		t.Fatal(err)
	}
	done := make(chan int, 1)
	go func() {
		w := httptest.NewRecorder()
		f.mux.ServeHTTP(w, req)
		done <- w.Code
	}()
	// Confirm a real lock wait instead of relying on a sleep.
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
		case code := <-done:
			t.Fatalf("write bypassed the user lock: HTTP %d", code)
		case <-time.After(10 * time.Millisecond):
		}
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	if code := <-done; code != http.StatusUnauthorized {
		t.Fatalf("blocked account write: HTTP %d", code)
	}
}

func TestAdminBlockPreservesPendingPayment(t *testing.T) {
	f := openFixture(t)
	adminReportFixture(t, f)
	admin, cookie := adminFixture(t, f, "operator@example.org")
	const body = `{"email":"customer@example.org","password":"test-password"}`
	reg := f.request(t, "POST", "register", body, nil, 200)
	buyer := decode[contracts.User](t, reg)
	session := reg.Result().Cookies()[0]
	order := decode[contracts.Order](t, f.request(t, "POST", "orders", `{"scoreId":"piece-1","key":"before"}`, session, 200))
	change := func(disabled bool) {
		t.Helper()
		data := fmt.Sprintf(`{"role":"buyer","disabled":%t,"previousRole":"buyer","previousDisabled":%t}`, disabled, !disabled)
		adminRequest(t, f, "POST", "admin/users/"+buyer.ID, data, admin, cookie, 200)
	}
	change(true)
	f.request(t, "POST", "orders/"+order.ID+"/simulate", `{"status":"paid"}`, session, 401)
	// A signed provider event is independent of the disabled account session.
	event, err := json.Marshal(paymentEvent{EventID: "delayed", OrderID: order.ID, Amount: order.Amount, Currency: order.Currency, Status: "paid"})
	if err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := f.acceptPayment(t.Context(), event, f.provider.sign(event)); err != nil {
			t.Fatal(err)
		}
	}
	change(false)
	session = f.request(t, "POST", "login", body, nil, 200).Result().Cookies()[0]
	items := decode[[]contracts.Score](t, f.request(t, "GET", "library", "", session, 200))
	if len(items) != 1 || items[0].ID != order.ScoreID {
		t.Fatalf("lost payment for previous order: %+v", items)
	}
}
