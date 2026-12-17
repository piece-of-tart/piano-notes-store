//go:build integration

package market

import (
	"net/http/httptest"
	"strings"
	"testing"

	"piano/contracts"
)

func TestFavorites(t *testing.T) {
	f := openFixture(t)
	ctx := t.Context()
	seller, sellerCookie := f.as(t, "seller")
	_, mod := f.as(t, "moderator")
	_, owner := f.as(t, "buyer")
	stranger, other := f.asEmail(t, "buyer", "other@example.org")
	f.request(t, "GET", "favorites", "", nil, 401)
	f.request(t, "POST", "favorites", "{}", nil, 401)
	edition := contracts.Score{Composer: "Author", Level: 2, Cover: 1, Pages: 1, Price: 25000, DurationMs: 25000, PreviewMs: 6250}
	for _, id := range []string{"one", "two", "three"} {
		edition.ID, edition.Title = id, id
		if err := f.PublishDemo(ctx, seller.ID, edition, id); err != nil {
			t.Fatal(err)
		}
	}

	add := `{"action":"add","scoreIds":["one"]}`
	r := httptest.NewRequest("POST", "/api/favorites", strings.NewReader(add))
	r.AddCookie(owner)
	r.Header.Set("X-Piano-Account", stranger.ID)
	w := httptest.NewRecorder()
	f.mux.ServeHTTP(w, r)
	if w.Code != 409 {
		t.Fatalf("stale tab changed another account: %d", w.Code)
	}
	for _, body := range []string{
		`{}`, `{"action":"add","scoreIds":[]}`, `{"action":"remove","scoreIds":["one","two"]}`,
		`{"action":"replace","scoreIds":["one"]}`, `{"action":"add","scoreIds":["bad/value"]}`,
		`{"action":"import","scoreIds":[` + strings.Repeat(`"one",`, 100) + `"one"]}`,
	} {
		f.request(t, "POST", "favorites", body, owner, 400)
	}
	if rows := decode[[]contracts.Score](t, f.request(t, "GET", "favorites", "", owner, 200)); rows == nil || len(rows) != 0 {
		t.Fatal(rows)
	}
	draft := f.postScore(t, sellerCookie, "", "", true, 200)
	f.request(t, "POST", "favorites", `{"action":"add","scoreIds":["`+draft.ID+`"]}`, owner, 404)
	first := decode[[]contracts.Score](t, f.request(t, "POST", "favorites", add, owner, 200))
	if len(first) != 1 || first[0].ID != "one" || first[0].Owned {
		t.Fatalf("favorite granted access: %+v", first)
	}
	merge := `{"action":"import","scoreIds":["three","two","absent","one"]}`
	for range 2 {
		saved := decode[[]contracts.Score](t, f.request(t, "POST", "favorites", merge, owner, 200))
		if len(saved) != 3 || saved[0].ID != "three" || saved[1].ID != "two" || saved[2].ID != "one" {
			t.Fatal(saved)
		}
	}
	if saved := decode[[]contracts.Score](t, f.request(t, "GET", "favorites", "", other, 200)); len(saved) != 0 {
		t.Fatal("cross-account disclosure", saved)
	}

	order := decode[contracts.Order](t, f.request(t, "POST", "orders", `{"scoreId":"one","key":"favorite"}`, owner, 200))
	f.request(t, "POST", "orders/"+order.ID+"/simulate", `{"status":"paid"}`, owner, 200)
	if err := f.SetSalesPaused(ctx, true); err != nil {
		t.Fatal(err)
	}
	f.request(t, "POST", "favorites", add, other, 200)
	f.request(t, "POST", "scores/one/unlist", `{"reason":"Переработано"}`, mod, 200)
	edition.ID, edition.WorkID, edition.Price = "four", "one", 33000
	if err := f.PublishDemo(ctx, seller.ID, edition, edition.ID); err != nil {
		t.Fatal(err)
	}
	if rows := decode[[]contracts.Score](t, f.request(t, "GET", "favorites", "", other, 200)); len(rows) != 0 {
		t.Fatalf("hidden edition leaked or silently replaced: %+v", rows)
	}
	f.request(t, "POST", "favorites", add, other, 404)
	_, second := f.as(t, "buyer")
	for range 2 {
		saved := decode[[]contracts.Score](t, f.request(t, "POST", "favorites", `{"action":"remove","scoreIds":["two"]}`, second, 200))
		if len(saved) != 2 || saved[0].ID != "three" || saved[1].ID != "one" || !saved[1].Owned || saved[1].Reason != "" || len(saved[1].History) != 0 {
			t.Fatalf("bad owned edition: %+v", saved)
		}
	}
	if rows := decode[[]contracts.Score](t, f.request(t, "GET", "favorites", "", owner, 200)); len(rows) != 2 {
		t.Fatal("session changes did not persist")
	}
}
