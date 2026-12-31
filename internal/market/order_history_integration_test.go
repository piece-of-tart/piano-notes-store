//go:build integration

package market

import (
	"fmt"
	"strings"
	"testing"

	"piano/contracts"
)

func TestOrderPreservesExcerptAfterReplacement(t *testing.T) {
	f := openFixture(t)
	seller, author := f.as(t, "seller")
	_, owner := f.as(t, "buyer")
	_, moderator := f.as(t, "moderator")
	edition := contracts.Score{
		ID: "theme", Title: "Study", Composer: "Tutor", Arranger: "Мария Соколова", Excerpt: true,
		Level: 1, Cover: 1, Price: 12575, Pages: 1, DurationMs: 20000, PreviewMs: 5000,
	}
	if err := f.PublishDemo(t.Context(), seller.ID, edition, edition.ID); err != nil {
		t.Fatal(err)
	}
	order := decode[contracts.Order](t, f.request(t, "POST", "orders", `{"scoreId":"theme","key":"first"}`, owner, 200))
	if !order.Excerpt || order.ScoreID != edition.ID {
		t.Fatalf("checkout lost the excerpt mark: %+v", order)
	}
	f.request(t, "POST", "scores/theme/unlist", `{"reason":"Новая редакция"}`, moderator, 200)
	edition.ID, edition.WorkID, edition.Excerpt = "whole", "theme", false
	if err := f.PublishDemo(t.Context(), seller.ID, edition, edition.ID); err != nil {
		t.Fatal(err)
	}
	path := "orders/" + order.ID
	if got := decode[contracts.Order](t, f.request(t, "GET", path, "", owner, 200)); got != order {
		t.Fatalf("replacement changed pending checkout: %+v", got)
	}
	order.Status = "paid"
	if got := decode[contracts.Order](t, f.request(t, "POST", path+"/simulate", `{"status":"paid"}`, owner, 200)); got != order {
		t.Fatalf("payment changed edition details: %+v", got)
	}
	history := decode[[]contracts.Order](t, f.request(t, "GET", "orders", "", owner, 200))
	sales := decode[[]contracts.Order](t, f.request(t, "GET", "sales", "", author, 200))
	if len(history) != 1 || history[0] != order || len(sales) != 1 || sales[0] != order {
		t.Fatalf("excerpt order differs in history and sales: %+v / %+v", history, sales)
	}
	// Legacy clients should see the original response shape for unmarked editions.
	next := f.request(t, "POST", "orders", `{"scoreId":"whole","key":"second"}`, owner, 200)
	if strings.Contains(next.Body.String(), `"excerpt"`) {
		t.Fatalf("replacement inherited an excerpt mark: %s", next.Body)
	}
}

func TestOrderHistory(t *testing.T) {
	f := openFixture(t)
	ctx := t.Context()
	seller, sellerCookie := f.as(t, "seller")
	_, owner := f.as(t, "buyer")
	_, other := f.asEmail(t, "buyer", "other@example.org")
	f.request(t, "GET", "orders", "", nil, 401)

	var want []contracts.Order
	for _, status := range []string{"cancelled", "failed", "paid", "pending"} {
		score := contracts.Score{ID: status, Title: "Study " + status, Composer: "Tutor", Level: 1, Cover: 1, Price: 12575, Pages: 2, DurationMs: 20000, PreviewMs: 5000}
		if err := f.PublishDemo(ctx, seller.ID, score, score.ID); err != nil {
			t.Fatal(err)
		}
		body := fmt.Sprintf(`{"scoreId":"%s","key":"%s"}`, score.ID, score.ID)
		order := decode[contracts.Order](t, f.request(t, "POST", "orders", body, owner, 200))
		if status != "pending" {
			body := fmt.Sprintf(`{"status":"%s"}`, status)
			order = decode[contracts.Order](t, f.request(t, "POST", "orders/"+order.ID+"/simulate", body, owner, 200))
		}
		want = append(want, order)
	}

	f.request(t, "POST", "logout", "", owner, 200)
	f.request(t, "GET", "orders", "", owner, 401)
	if err := f.SetSalesPaused(ctx, true); err != nil {
		t.Fatal(err)
	}
	_, session := f.as(t, "buyer")
	history := decode[[]contracts.Order](t, f.request(t, "GET", "orders", "", session, 200))
	if len(history) != len(want) {
		t.Fatalf("got %d orders, want %d", len(history), len(want))
	}
	for i, order := range history {
		if order != want[len(want)-1-i] {
			t.Fatalf("unexpected order at index %d: %+v", i, order)
		}
	}
	if rows := decode[[]contracts.Order](t, f.request(t, "GET", "orders", "", other, 200)); rows == nil || len(rows) != 0 {
		t.Fatalf("another buyer should receive an empty list, got %#v", rows)
	}
	if rows := decode[[]contracts.Order](t, f.request(t, "GET", "orders", "", sellerCookie, 200)); len(rows) != 0 {
		t.Fatalf("seller's sales appeared in their own order history: %+v", rows)
	}
}
