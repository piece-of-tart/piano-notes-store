package market

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"piano/contracts"
)

func TestMatchesAccount(t *testing.T) {
	buyer := &contracts.User{ID: "buyer"}
	for _, test := range []struct {
		account string
		user    *contracts.User
		want    bool
	}{
		{"", nil, true},
		{"", buyer, true},
		{"guest", nil, true},
		{"guest", buyer, false},
		{"buyer", nil, false},
		{"buyer", buyer, true},
		{"stranger", buyer, false},
	} {
		r := httptest.NewRequest("GET", "/api/scores", nil)
		if test.account != "" {
			r.Header.Set("X-Piano-Account", test.account)
		}
		if matchesAccount(r, test.user) != test.want {
			t.Errorf("header %q, session %+v: want %t", test.account, test.user, test.want)
		}
	}
}

func TestCatalogAndLibraryAccount(t *testing.T) {
	f := openFixture(t)
	seller, _ := f.as(t, "seller")
	_, mod := f.as(t, "moderator")
	buyer, owner := f.as(t, "buyer")
	other, second := f.asEmail(t, "buyer", "other@example.org")
	edition := contracts.Score{ID: "first", Title: "Study", Composer: "Tutor", Level: 2, Cover: 1, Price: 12575, Pages: 2, DurationMs: 20000, PreviewMs: 5000}
	if err := f.PublishDemo(t.Context(), seller.ID, edition, edition.ID); err != nil {
		t.Fatal(err)
	}
	order := decode[contracts.Order](t, f.request(t, "POST", "orders", `{"scoreId":"first","key":"purchase"}`, owner, 200))
	f.request(t, "POST", "orders/"+order.ID+"/simulate", `{"status":"paid"}`, owner, 200)

	get := func(path string, cookie *http.Cookie, account string, status int) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest("GET", "/api/"+path, nil)
		if account != "" {
			r.Header.Set("X-Piano-Account", account)
		}
		if cookie != nil {
			r.AddCookie(cookie)
		}
		w := httptest.NewRecorder()
		f.mux.ServeHTTP(w, r)
		if w.Code != status {
			t.Fatalf("GET %s for %q => %d %s, expected %d", path, account, w.Code, w.Body, status)
		}
		return w
	}
	const catalog = "scores?ids=first,second&sort=selection"
	for _, path := range []string{catalog, "library", "scores/first/reviews"} {
		get(path, owner, buyer.ID, 200)
		get(path, owner, other.ID, 409)
		get(path, second, buyer.ID, 409)
		get(path, owner, "guest", 409)
		get(path, owner, "", 200)
	}
	for _, path := range []string{catalog, "scores/first/reviews"} {
		get(path, nil, "guest", 200)
		get(path, nil, buyer.ID, 409)
	}
	get("library", nil, buyer.ID, 401)

	// A replacement appears in the catalog, but the practice session still
	// belongs to the exact edition the user purchased.
	f.request(t, "POST", "scores/first/unlist", `{"reason":"Переработано"}`, mod, 200)
	edition.ID, edition.WorkID = "second", "first"
	if err := f.PublishDemo(t.Context(), seller.ID, edition, edition.ID); err != nil {
		t.Fatal(err)
	}
	current := decode[struct {
		Items []contracts.Score
		Total int
	}](t, get(catalog, owner, buyer.ID, 200))
	if current.Total != 1 || len(current.Items) != 1 || current.Items[0].ID != "second" || current.Items[0].Owned {
		t.Fatalf("unexpected catalog after replacement: %+v", current)
	}
	lib := decode[[]contracts.Score](t, get("library", owner, buyer.ID, 200))
	if len(lib) != 1 || lib[0].ID != "first" || !lib[0].Owned || lib[0].State != "unlisted" {
		t.Fatalf("lost purchased edition: %+v", lib)
	}
	if got := decode[[]contracts.Score](t, get("library", second, other.ID, 200)); len(got) != 0 {
		t.Fatalf("unexpected edition for second buyer: %+v", got)
	}
}

func TestCatalogSelection(t *testing.T) {
	f := openFixture(t)
	seller, _ := f.as(t, "seller")
	for index, id := range []string{"a", "b", "c", "old", "unrelated"} {
		score := contracts.Score{ID: id, Title: "Piano", Composer: "Tutor", Level: 1 + index%2, Cover: 1, Price: 100 + index, Pages: 1, DurationMs: 5000, PreviewMs: 1250}
		if err := f.PublishDemo(t.Context(), seller.ID, score, id); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := f.db.ExecContext(t.Context(), "UPDATE scores SET state='unlisted' WHERE id='old'"); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		query, ids string
		total      int
	}{
		{"&sort=selection", "cab", 3},
		{"&sort=selection&level=1", "ca", 2},
		{"&sort=selection&page=2&limit=1", "a", 3},
		{"&sort=selection&maxPrice=100", "a", 1},
		{"&sort=asc", "abc", 3},
	} {
		got := decode[struct {
			Items []contracts.Score
			Total int
		}](t, f.request(t, "GET", "scores?ids=c,missing,old,a,b,c"+test.query, "", nil, 200))
		var ids string
		for _, s := range got.Items {
			ids += s.ID
		}
		if ids != test.ids || got.Total != test.total {
			t.Errorf("%s: got %q total %d", test.query, ids, got.Total)
		}
	}
	for _, q := range []string{"sort=selection", "ids=", "ids=a,,b", "ids=a/b", "ids=" + strings.Repeat("a,", 100) + "b"} {
		f.request(t, "GET", "scores?"+q, "", nil, 400)
	}
}
