//go:build integration

package market

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"piano/contracts"
)

func TestVerifiedReviews(t *testing.T) {
	f := openFixture(t)
	seller, author := f.as(t, "seller")
	_, mod := f.as(t, "moderator")
	buyer, first := f.as(t, "buyer")
	stranger, second := f.asEmail(t, "buyer", "second@example.org")
	edition := contracts.Score{ID: "edition", Title: "Study", Composer: "Tutor", Level: 2, Cover: 1, Price: 12575, Pages: 2, DurationMs: 20000, PreviewMs: 5000}
	if err := f.PublishDemo(t.Context(), seller.ID, edition, edition.ID); err != nil {
		t.Fatal(err)
	}
	const path = "scores/edition/reviews"
	const add = `{"action":"save","review":{"rating":4,"difficulty":"asListed"}}`
	const edit = `{"action":"save","review":{"rating":5,"difficulty":"easier"}}`
	const remove = `{"action":"remove"}`
	request := func(cookie *http.Cookie, body string) contracts.ReviewSummary {
		method := "GET"
		if body != "" {
			method = "POST"
		}
		return decode[contracts.ReviewSummary](t, f.request(t, method, path, body, cookie, 200))
	}

	if got := request(nil, ""); got != (contracts.ReviewSummary{}) {
		t.Fatalf("new edition already has ratings: %+v", got)
	}
	f.request(t, "POST", path, add, nil, 401)
	f.request(t, "GET", "scores/unknown/reviews", "", nil, 404)
	for _, cookie := range []*http.Cookie{author, mod, first} {
		f.request(t, "POST", path, add, cookie, 403)
	}
	for _, cookie := range []*http.Cookie{first, second} {
		order := decode[contracts.Order](t, f.request(t, "POST", "orders", `{"scoreId":"edition","key":"purchase"}`, cookie, 200))
		f.request(t, "POST", path, add, cookie, 403)
		f.request(t, "POST", "orders/"+order.ID+"/simulate", `{"status":"paid"}`, cookie, 200)
	}
	for _, bad := range []string{
		`{}`, `{"action":"save"}`, `{"action":"remove","review":{"rating":4,"difficulty":"asListed"}}`,
		`{"action":"save","review":{"rating":0,"difficulty":"easier"}}`,
		`{"action":"save","review":{"rating":6,"difficulty":"harder"}}`,
		`{"action":"save","review":{"rating":4,"difficulty":"unknown"}}`,
		`{"action":"save","review":{"rating":4,"difficulty":"harder","text":"spam"}}`,
	} {
		f.request(t, "POST", path, bad, first, 400)
	}
	for range 2 {
		got := request(first, add)
		if !got.CanReview || got.Mine == nil || got.Mine.Rating != 4 || got.Mine.Difficulty != "asListed" || got.AsListed != 1 || got.Count != 1 {
			t.Fatalf("unexpected own rating: %+v", got)
		}
	}
	if got := request(second, ""); !got.CanReview || got.Mine != nil || got.Count != 1 {
		t.Fatalf("wrong account data: %+v", got)
	}
	r := httptest.NewRequest("POST", "/api/"+path, strings.NewReader(remove))
	r.Header.Set("X-Piano-Account", stranger.ID)
	r.AddCookie(first)
	w := httptest.NewRecorder()
	f.mux.ServeHTTP(w, r)
	if w.Code != 409 {
		t.Fatalf("accepted stale tab: %d", w.Code)
	}
	request(second, `{"action":"save","review":{"rating":2,"difficulty":"harder"}}`)
	got := request(first, edit)
	if got.Mine == nil || got.Mine.Rating != 5 || got.Mine.Difficulty != "easier" || got.Count != 2 || got.Average != 3.5 || got.AsListed != 0 || got.Easier != 1 || got.Harder != 1 {
		t.Fatalf("unexpected aggregate after edit: %+v", got)
	}
	got.Mine = nil
	got.CanReview = false
	for _, cookie := range []*http.Cookie{nil, author, mod} {
		res := f.request(t, "GET", path, "", cookie, 200)
		for _, private := range []string{buyer.ID, stranger.ID, buyer.Email, stranger.Email, buyer.Name} {
			if strings.Contains(res.Body.String(), private) {
				t.Fatalf("private data exposed in %s", res.Body)
			}
		}
		if public := decode[contracts.ReviewSummary](t, res); public != got {
			t.Fatalf("incorrect public summary: %+v", public)
		}
	}
	f.request(t, "POST", "scores/edition/unlist", `{"reason":"Переработано"}`, mod, 200)
	f.request(t, "GET", path, "", nil, 404)
	edition.ID, edition.WorkID = "new", "edition"
	if err := f.PublishDemo(t.Context(), seller.ID, edition, edition.ID); err != nil {
		t.Fatal(err)
	}
	if fresh := decode[contracts.ReviewSummary](t, f.request(t, "GET", "scores/new/reviews", "", first, 200)); fresh != (contracts.ReviewSummary{}) {
		t.Fatalf("new edition inherited previous ratings: %+v", fresh)
	}
	for range 2 {
		if got := request(first, remove); got.Count != 1 || got.Average != 2 || got.Mine != nil || !got.CanReview {
			t.Fatalf("removing own rating changed another buyer's rating: %+v", got)
		}
	}
}
