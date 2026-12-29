package market

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"piano/contracts"
)

func TestReadPieceRequest(t *testing.T) {
	read := func(body string) (contracts.PieceRequest, error) {
		r := httptest.NewRequest("POST", "/api/requests", strings.NewReader(body))
		return readPieceRequest(httptest.NewRecorder(), r)
	}
	title := strings.Repeat("ё", 120)
	v, err := read(fmt.Sprintf(`{"action":"add","title":%q,"artist":" И.С.Бах  /  AC/DC ","level":3}`, title))
	if err != nil || v.Title != title || v.Artist != "И.С.Бах / AC/DC" || v.Level != 3 {
		t.Fatal(v, err)
	}
	for _, invalid := range []string{
		"", "  \t ", title + "!", "A\x00B", "a\u200bb", "HTTPS://example.org",
		"Сайт www.example.com", "user@example.net", "https:site", "t.me/name", "сайт.рф",
	} {
		if got := requestText(invalid); got != "" {
			t.Errorf("accepted %q", invalid)
		}
	}
	for _, body := range []string{
		`{}`, `null`, `{"action":"remove","id":""}`, `{"action":"remove","id":"a/b"}`,
		`{"action":"remove","id":"item","artist":""}`,
		`{"action":"add","title":"A","artist":"B","level":1,"id":""}`,
		`{"action":"add","title":"A","artist":"B","level":1,"userId":"someone"}`,
		`{"action":"add","title":"A","artist":"B","level":1,"file":"audio"}`,
		`{"action":"add","title":"A","artist":"B","level":1} {}`,
		`{"action":"add","title":"A","level":1}`,
		`{"action":"add","title":" ","artist":"B","level":1}`,
		`{"action":"add","title":"A","artist":"B","level":"2"}`,
		`{"action":"add","title":"A","artist":"B","level":0}`,
		`{"action":"add","title":"A","artist":"B","level":4}`,
		`{"action":"pay","title":"A","artist":"B","level":1}`,
	} {
		if _, err := read(body); err == nil {
			t.Errorf("accepted %s", body)
		}
	}
}

func TestPieceRequests(t *testing.T) {
	f := openFixture(t)
	user, buyer := f.as(t, "buyer")
	_, seller := f.as(t, "seller")
	_, mod := f.as(t, "moderator")
	const add = `{"action":"add","title":"  Тёплый  ветер ","artist":"Анна Ветрова","level":1}`
	const same = `{"action":"add","title":"ТЁПЛЫЙ\u00a0ВЕТЕР","artist":"анна    ветрова ","level":1}`
	f.request(t, "GET", "requests", "", nil, 401)
	f.request(t, "POST", "requests", add, nil, 401)
	f.request(t, "GET", "requests/summary", "", nil, 401)
	f.request(t, "GET", "requests/summary", "", buyer, 403)
	f.request(t, "GET", "requests/summary", "", seller, 403)
	f.request(t, "POST", "requests", `{"action":"add","title":"A","artist":"site.ru","level":1}`, buyer, 400)
	for _, method := range []string{"GET", "POST"} {
		r := httptest.NewRequest(method, "/api/requests", strings.NewReader(add))
		r.AddCookie(seller)
		r.Header.Set("X-Piano-Account", user.ID)
		w := httptest.NewRecorder()
		f.mux.ServeHTTP(w, r)
		if w.Code != 409 {
			t.Fatalf("stale %s accepted: %d", method, w.Code)
		}
	}
	own := func(cookie *http.Cookie, body string) []contracts.PieceRequest {
		t.Helper()
		method := "GET"
		if body != "" {
			method = "POST"
		}
		return decode[[]contracts.PieceRequest](t, f.request(t, method, "requests", body, cookie, 200))
	}
	summary := func() []contracts.RequestedPiece {
		t.Helper()
		w := f.request(t, "GET", "requests/summary", "", mod, 200)
		for _, row := range decode[[]map[string]any](t, w) {
			if len(row) != 4 || row["title"] == nil || row["artist"] == nil || row["level"] == nil || row["count"] == nil {
				t.Fatalf("unexpected summary fields: %v", row)
			}
		}
		return decode[[]contracts.RequestedPiece](t, w)
	}
	if got := summary(); got == nil || len(got) != 0 {
		t.Fatal("expected an empty array", got)
	}
	first := own(buyer, add)
	if len(first) != 1 || first[0].ID == "" || first[0].Title != "Тёплый ветер" || !slices.Equal(first, own(buyer, same)) {
		t.Fatal("duplicate or non-normalized request", first)
	}
	remove := fmt.Sprintf(`{"action":"remove","id":%q}`, first[0].ID)
	if got := own(seller, remove); got == nil || len(got) != 0 || !slices.Equal(first, own(buyer, "")) {
		t.Fatal("another user read or removed a request", got)
	}
	own(seller, same)
	own(mod, same)
	own(buyer, strings.Replace(add, `"level":1`, `"level":2`, 1))
	got := own(buyer, strings.Replace(add, "Анна Ветрова", "Другой автор", 1))
	if len(got) != 3 || got[0].Artist != "Другой автор" || got[1].Level != 2 || got[2] != first[0] {
		t.Fatal("lost distinct requests or order", got)
	}
	ranking := summary()
	if len(ranking) != 3 || ranking[0] != (contracts.RequestedPiece{Title: "Тёплый ветер", Artist: "Анна Ветрова", Level: 1, Count: 3}) {
		t.Fatal("wrong summary", ranking)
	}
	for range 2 {
		if len(own(buyer, remove)) != 2 || summary()[0].Count != 2 {
			t.Fatal("withdrawal should remove exactly one vote")
		}
	}
	if got := decode[[]contracts.Order](t, f.request(t, "GET", "orders", "", buyer, 200)); len(got) != 0 {
		t.Fatal("request created an order")
	}
	if _, err := f.db.ExecContext(t.Context(), "DELETE FROM users WHERE id=$1", user.ID); err != nil {
		t.Fatal(err)
	}
	if got := summary(); len(got) != 1 || got[0].Count != 2 {
		t.Fatal("deleted account left requests behind", got)
	}
}

func TestPieceRequestLegacyUnicodeKeys(t *testing.T) {
	f := openFixture(t)
	user, buyer := f.as(t, "buyer")
	_, seller := f.as(t, "seller")
	_, mod := f.as(t, "moderator")
	// Older releases used lower-case keys without NFC. The original owner
	// has two equivalent requests and no free slots. Neither stored key
	// pair is byte-identical to a new request with both fields composed.
	const title = "Гре\u0308зы"
	const artist = "Але\u0308на"
	if _, err := f.db.ExecContext(t.Context(), `
		INSERT INTO piece_requests(user_id,title,artist,title_key,artist_key,level)
		VALUES ($1,$2,$3,$4,$5,1),($1,'Грёзы',$3,'грёзы',$5,1)`,
		user.ID, title, artist, strings.ToLower(title), strings.ToLower(artist)); err != nil {
		t.Fatal(err)
	}
	if _, err := f.db.ExecContext(t.Context(), `
		INSERT INTO piece_requests(user_id,title,artist,title_key,artist_key,level)
		SELECT $1,'piece '||n,'artist','piece '||n,'artist',1 FROM generate_series(1,18) n`, user.ID); err != nil {
		t.Fatal(err)
	}
	before := decode[[]contracts.PieceRequest](t, f.request(t, "GET", "requests", "", buyer, 200))
	if len(before) != 20 || before[19].Title != title || before[19].Artist != artist || before[18].Title != "Грёзы" {
		t.Fatal("lost original text or historical duplicates", before)
	}
	const retry = `{"action":"add","title":"ГРЁЗЫ","artist":"АЛЁНА","level":1}`
	if got := decode[[]contracts.PieceRequest](t, f.request(t, "POST", "requests", retry, buyer, 200)); !slices.Equal(got, before) {
		t.Fatal("retry changed an existing request at the limit", got)
	}
	const add = `{"action":"add","title":%q,"artist":%q,"level":%d}`
	f.request(t, "POST", "requests", fmt.Sprintf(add, title, artist, 2), buyer, 400)
	first := decode[[]contracts.PieceRequest](t, f.request(t, "POST", "requests", fmt.Sprintf(add, title, artist, 1), seller, 200))
	if len(first) != 1 || first[0].Title != title || first[0].Artist != artist ||
		!slices.Equal(first, decode[[]contracts.PieceRequest](t, f.request(t, "POST", "requests", retry, seller, 200))) {
		t.Fatal("new requests must preserve display text and deduplicate by NFC", first)
	}
	for _, body := range []string{
		fmt.Sprintf(add, "Грезы", artist, 1), fmt.Sprintf(add, title, "Алена", 1),
		fmt.Sprintf(add, "Грёзы!", artist, 1), fmt.Sprintf(add, title, artist, 2),
	} {
		f.request(t, "POST", "requests", body, seller, 200)
	}
	summary := func() []contracts.RequestedPiece {
		t.Helper()
		return decode[[]contracts.RequestedPiece](t, f.request(t, "GET", "requests/summary", "", mod, 200))
	}
	want := contracts.RequestedPiece{Title: title, Artist: artist, Level: 1, Count: 2}
	if got := summary(); len(got) != 23 || got[0] != want || got[1].Count != 1 {
		t.Fatal("expected one vote per reader, distinct letters, punctuation and levels", got)
	}
	// Withdrawing the oldest request keeps the buyer's single vote and
	// switches the public spelling to the next oldest request.
	remove := fmt.Sprintf(`{"action":"remove","id":%q}`, before[19].ID)
	got := decode[[]contracts.PieceRequest](t, f.request(t, "POST", "requests", remove, buyer, 200))
	want.Title = "Грёзы"
	if ranking := summary(); !slices.Equal(got, before[:19]) || len(ranking) != 23 || ranking[0] != want {
		t.Fatal("withdrawing one legacy request changed the other")
	}
}

func TestConcurrentPieceRequestLimit(t *testing.T) {
	f := openFixture(t)
	_, cookie := f.as(t, "buyer")
	const add = `{"action":"add","title":"Piece %d","artist":"Artist","level":1}`
	for i := range 19 {
		f.request(t, "POST", "requests", fmt.Sprintf(add, i), cookie, 200)
	}
	const tries = 8
	codes := make(chan int, tries)
	for i := range tries {
		go func() {
			r := httptest.NewRequest("POST", "/api/requests", strings.NewReader(fmt.Sprintf(add, i+19)))
			r.AddCookie(cookie)
			w := httptest.NewRecorder()
			f.mux.ServeHTTP(w, r)
			codes <- w.Code
		}()
	}
	counts := map[int]int{}
	for range tries {
		counts[<-codes]++
	}
	if counts[200] != 1 || counts[400] != tries-1 {
		t.Fatal("competing final requests", counts)
	}
	// Retrying a previous request must succeed even at the limit.
	got := decode[[]contracts.PieceRequest](t, f.request(t, "POST", "requests", fmt.Sprintf(add, 0), cookie, 200))
	if len(got) != 20 || got[19].Title != "Piece 0" {
		t.Fatal("retry changed existing requests", got)
	}
	f.request(t, "POST", "requests", fmt.Sprintf(`{"action":"remove","id":%q}`, got[0].ID), cookie, 200)
	f.request(t, "POST", "requests", fmt.Sprintf(add, 100), cookie, 200)
}

func TestPieceRequestSummaryLimit(t *testing.T) {
	f := openFixture(t)
	_, mod := f.as(t, "moderator")
	// Six readers, each with 17 distinct titles and one shared title.
	for i := range 6 {
		u, _ := f.asEmail(t, "buyer", fmt.Sprintf("reader%d@example.org", i))
		_, err := f.db.ExecContext(t.Context(), `
			INSERT INTO piece_requests(user_id,title,artist,title_key,artist_key,level)
			SELECT $1,'piece '||n,'artist','piece '||n,'artist',1
			FROM generate_series($2::int,$2::int+16) n
			UNION ALL SELECT $1,'winner','artist','winner','artist',1`, u.ID, i*17)
		if err != nil {
			t.Fatal(err)
		}
	}
	got := decode[[]contracts.RequestedPiece](t, f.request(t, "GET", "requests/summary", "", mod, 200))
	if len(got) != 100 || got[0].Title != "winner" || got[0].Count != 6 || got[99].Count != 1 {
		t.Fatal("unexpected top 100", got)
	}
}
