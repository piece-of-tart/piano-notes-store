package market

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"piano/contracts"
)

func TestReadCorrectionInput(t *testing.T) {
	read := func(body string) (correctionInput, error) {
		r := httptest.NewRequest("POST", "/api/scores/x/corrections", strings.NewReader(body))
		return readCorrectionInput(httptest.NewRecorder(), r)
	}
	for _, kind := range []string{"notation", "legibility", "audio", "mismatch"} {
		v, err := read(fmt.Sprintf(`{"key":%q,"kind":%q,"page":500}`, strings.Repeat("x", 128), kind))
		if err != nil || v.Kind != kind || v.PositionMs != nil || v.Bar != nil || v.Hand != "" {
			t.Fatal(v, err)
		}
	}
	const input = `{"key":"x","kind":"notation","page":1`
	for _, body := range []string{
		`{}`, `null`, input + "} {}", `{"key":"x","kind":"notation"}`,
		`{"key":"x","kind":"invalid","page":1}`, `{"kind":"audio","page":1}`,
		`{"key":"x","kind":"audio","page":0}`, `{"key":"x","kind":"audio","page":501}`,
		`{"key":"x@example.org","kind":"audio","page":1}`,
		fmt.Sprintf(`{"key":%q,"kind":"audio","page":1}`, strings.Repeat("x", 129)),
		input + `,"positionMs":null}`, input + `,"positionMs":-1}`, input + `,"positionMs":900000}`,
		input + `,"positionMs":1.2}`, input + `,"bar":"1"}`, input + `,"bar":0}`, input + `,"bar":10000}`,
		input + `,"hand":""}`, input + `,"hand":"both"}`, input + `,"text":"contact me"}`,
		input + `,"userId":"reader"}`, input + `,"scoreId":"other"}`, input + `,"file":"audio"}`,
	} {
		if _, err := read(body); err == nil {
			t.Errorf("accepted %s", body)
		}
	}
}

func correctionHTTP(f *fixture, path, body string, cookie *http.Cookie, account string) *httptest.ResponseRecorder {
	method := "GET"
	if body != "" {
		method = "POST"
	}
	r := httptest.NewRequest(method, "/api/"+path, strings.NewReader(body))
	if cookie != nil {
		r.AddCookie(cookie)
	}
	if account != "" {
		r.Header.Set("X-Piano-Account", account)
	}
	w := httptest.NewRecorder()
	f.mux.ServeHTTP(w, r)
	return w
}

func TestEditionCorrections(t *testing.T) {
	f := openFixture(t)
	seller, author := f.as(t, "seller")
	foreign, otherAuthor := f.asEmail(t, "seller", "publisher@example.org")
	mod, moderator := f.as(t, "moderator")
	buyer, reader := f.as(t, "buyer")
	other, second := f.asEmail(t, "buyer", "second@example.org")
	d := contracts.Score{ID: "edition", Title: "Study", Composer: "Tutor", Arranger: "Editor", Excerpt: true,
		Level: 2, Cover: 1, Price: 12575, Pages: 2, DurationMs: 20000, PreviewMs: 5000}
	if err := f.PublishDemo(t.Context(), seller.ID, d, d.ID); err != nil {
		t.Fatal(err)
	}
	request := func(path, body string, cookie *http.Cookie, account string, want int) *httptest.ResponseRecorder {
		t.Helper()
		w := correctionHTTP(f, path, body, cookie, account)
		if w.Code != want {
			t.Fatalf("%s %s => %d %s, expected %d", path, body, w.Code, w.Body, want)
		}
		return w
	}
	list := func(path string, cookie *http.Cookie, account string) []contracts.Correction {
		t.Helper()
		w := request(path, "", cookie, account, 200)
		for _, private := range []string{buyer.ID, buyer.Name, buyer.Email, other.ID, other.Email, "private-key", "orderId", "readerId", "idem_key"} {
			if strings.Contains(w.Body.String(), private) {
				t.Fatalf("private data exposed in %s", w.Body)
			}
		}
		items := decode[[]contracts.Correction](t, w)
		if items == nil {
			t.Fatal("expected an array")
		}
		return items
	}
	const path = "scores/edition/corrections"
	const add = `{"key":"private-key","kind":"mismatch","page":2,"positionMs":0,"bar":9999,"hand":"left"}`
	for _, body := range []string{"", add} {
		request(path, body, nil, "", 401)
		request(path, body, reader, "", 409)
		request(path, body, reader, other.ID, 409)
		request(path, body, reader, buyer.ID, 403)
		request(path, body, author, seller.ID, 403)
		request(path, body, moderator, mod.ID, 403)
		request("scores/unknown/corrections", body, reader, buyer.ID, 404)
	}
	request("corrections", "", nil, "", 401)
	request("corrections", "", moderator, buyer.ID, 409)
	request("corrections", "", reader, buyer.ID, 403)
	order := decode[contracts.Order](t, f.request(t, "POST", "orders", `{"scoreId":"edition","key":"purchase"}`, reader, 200))
	request(path, add, reader, buyer.ID, 403)
	f.request(t, "POST", "orders/"+order.ID+"/simulate", `{"status":"paid"}`, reader, 200)
	request(path, `{"key":"x","kind":"audio","page":3}`, reader, buyer.ID, 400)
	request(path, `{"key":"x","kind":"audio","page":1,"positionMs":20000}`, reader, buyer.ID, 400)
	first := decode[contracts.Correction](t, request(path, add, reader, buyer.ID, 200))
	if first.ID == "" || first.ScoreID != d.ID || !first.Excerpt || first.Unlisted || first.Status != "pending" ||
		first.Page != 2 || first.PositionMs == nil || *first.PositionMs != 0 || first.Bar == nil || *first.Bar != 9999 ||
		first.Hand != "left" || first.Kind != "mismatch" || first.Title != d.Title || first.Composer != d.Composer ||
		first.Arranger != d.Arranger || first.Level != d.Level {
		t.Fatalf("incomplete report: %+v", first)
	}
	if _, err := time.Parse(time.RFC3339, first.CreatedAt); err != nil {
		t.Fatal(err)
	}
	request(path, strings.Replace(add, `"positionMs":0,`, "", 1), reader, buyer.ID, 409)
	if got := list("corrections", author, seller.ID); len(got) != 0 {
		t.Fatal("pending report shown to seller", got)
	}
	f.request(t, "POST", "scores/edition/unlist", `{"reason":"Переработано"}`, moderator, 200)
	d.ID, d.WorkID, d.Price, d.Excerpt = "revised", "edition", 0, false
	if err := f.PublishDemo(t.Context(), seller.ID, d, d.ID); err != nil {
		t.Fatal(err)
	}
	if got := list("scores/revised/corrections", reader, buyer.ID); len(got) != 0 {
		t.Fatal("new version inherited old reports", got)
	}
	request("scores/revised/corrections", add, reader, buyer.ID, 409)
	request("scores/edition", "", moderator, other.ID, 409)
	request("scores/edition", "", second, other.ID, 404)
	request(path, "", second, other.ID, 404)
	for id, cookie := range map[string]*http.Cookie{seller.ID: author, mod.ID: moderator, buyer.ID: reader} {
		score := decode[contracts.Score](t, request("scores/edition", "", cookie, id, 200))
		if !score.Owned || score.State != "unlisted" || score.ID != first.ScoreID {
			t.Fatalf("missing access to original version: %+v", score)
		}
	}
	last := decode[contracts.Correction](t, request(path, `{"key":"end","kind":"audio","page":1,"positionMs":19999}`, reader, buyer.ID, 200))
	if !last.Unlisted || last.PositionMs == nil || *last.PositionMs != 19999 {
		t.Fatal(last)
	}
	if err := f.Migrate(t.Context()); err != nil {
		t.Fatal(err)
	}
	const yes = `{"status":"confirmed"}`
	const no = `{"status":"unverified"}`
	decision := "corrections/" + last.ID
	request(decision, yes, nil, "", 401)
	request(decision, yes, reader, buyer.ID, 403)
	request(decision, yes, author, seller.ID, 403)
	request(decision, yes, moderator, buyer.ID, 409)
	request(decision, `{"status":"pending"}`, moderator, mod.ID, 400)
	request(decision, `{"status":"confirmed","text":"spam"}`, moderator, mod.ID, 400)
	request("corrections/unknown", yes, moderator, mod.ID, 404)
	for range 2 {
		request(decision, yes, moderator, mod.ID, 200)
	}
	request(decision, no, moderator, mod.ID, 409)
	if got := list("corrections", moderator, mod.ID); len(got) != 2 || got[0].ID != first.ID || !got[0].Unlisted || got[1].Status != "confirmed" {
		t.Fatal("queue order or edition", got)
	}
	if got := list("corrections?limit=1&offset=1", moderator, mod.ID); len(got) != 1 || got[0].ID != last.ID {
		t.Fatal("incorrect page", got)
	}
	for _, query := range []string{"limit=0", "limit=101", "offset=-1", "offset=0&offset=1", "limit=2&limit=1"} {
		request("corrections?"+query, "", moderator, mod.ID, 400)
	}
	request("corrections/"+first.ID, no, moderator, mod.ID, 200)
	if got := decode[contracts.Correction](t, request(path, add, reader, buyer.ID, 200)); got.ID != first.ID || got.Status != "unverified" {
		t.Fatal("retry after decision", got)
	}
	if got := list(path, reader, buyer.ID); len(got) != 2 || got[0].ID != last.ID || got[0].Status != "confirmed" {
		t.Fatal("incorrect reader history", got)
	}
	if got := list("corrections?limit=1", author, seller.ID); len(got) != 1 || got[0].ID != last.ID {
		t.Fatal("seller must see only confirmed reports", got)
	}
	if got := list("corrections", otherAuthor, foreign.ID); len(got) != 0 {
		t.Fatal("other seller saw private reports", got)
	}
	// A free published revision is open to signed-in readers, with no inheritance
	// from the paid edition and no sharing between accounts.
	const revised = "scores/revised/corrections"
	request(revised, add, second, other.ID, 200)
	mine := decode[contracts.Correction](t, request(revised, add, moderator, mod.ID, 200))
	request("corrections/"+mine.ID, yes, moderator, mod.ID, 403)
	if got := list(revised, reader, buyer.ID); len(got) != 0 {
		t.Fatal("mixed readers", got)
	}
	if got := list(revised, second, other.ID); len(got) != 1 || got[0].ID == mine.ID || got[0].Excerpt || got[0].Unlisted {
		t.Fatal("incorrect free revision", got)
	}
	if got := decode[contracts.ReviewSummary](t, f.request(t, "GET", "scores/edition/reviews", "", reader, 200)); !got.CanReview || got.Count != 0 {
		t.Fatal("correction affected reviews", got)
	}
	if got := decode[[]contracts.Order](t, f.request(t, "GET", "orders", "", second, 200)); len(got) != 0 {
		t.Fatal("report created an order", got)
	}
}

func TestCorrectionLimitsAndConcurrentDecisions(t *testing.T) {
	f := openFixture(t)
	seller, _ := f.as(t, "seller")
	mod, moderator := f.as(t, "moderator")
	u, reader := f.as(t, "buyer")
	d := contracts.Score{ID: "free", Title: "Study", Composer: "Tutor", Level: 1, Cover: 1, Pages: 1, DurationMs: 20000, PreviewMs: 5000}
	if err := f.PublishDemo(t.Context(), seller.ID, d, d.ID); err != nil {
		t.Fatal(err)
	}
	const path = "scores/free/corrections"
	add := func(n int) *httptest.ResponseRecorder {
		body := fmt.Sprintf(`{"key":"report-%d","kind":"legibility","page":1,"bar":%d,"hand":"right"}`, n, n+1)
		return correctionHTTP(f, path, body, reader, u.ID)
	}
	const tries = 8
	responses := make(chan *httptest.ResponseRecorder, tries)
	for range tries {
		go func() { responses <- add(0) }()
	}
	var id string
	for range tries {
		w := <-responses
		got := decode[contracts.Correction](t, w)
		if w.Code != 200 || got.ID == "" || (id != "" && got.ID != id) {
			t.Fatal("retry created another report", w.Code, w.Body)
		}
		id = got.ID
	}
	for _, status := range []string{"confirmed", "unverified"} {
		go func() {
			body := fmt.Sprintf(`{"status":%q}`, status)
			responses <- correctionHTTP(f, "corrections/"+id, body, moderator, mod.ID)
		}()
	}
	if a, b := <-responses, <-responses; !(a.Code == 200 && b.Code == 409 || a.Code == 409 && b.Code == 200) {
		t.Fatal("conflicting moderator decisions", a.Code, b.Code)
	}
	for i := 1; i < 4; i++ {
		if w := add(i); w.Code != 200 {
			t.Fatal(w.Code, w.Body)
		}
	}
	for i := range tries {
		go func() { responses <- add(i + 4) }()
	}
	counts := map[int]int{}
	for range tries {
		counts[(<-responses).Code]++
	}
	if counts[200] != 1 || counts[429] != tries-1 {
		t.Fatal("concurrent final slot", counts)
	}
	age := func(hours int) {
		t.Helper()
		if _, err := f.db.ExecContext(t.Context(), "UPDATE corrections SET created_at=now()-$2::int*interval '1 hour' WHERE reader_id=$1", u.ID, hours); err != nil {
			t.Fatal(err)
		}
	}
	for batch := range 3 {
		age(2)
		for i := range 5 {
			if w := add(100 + batch*5 + i); w.Code != 200 {
				t.Fatal(w.Code, w.Body)
			}
		}
	}
	age(2)
	if w := add(200); w.Code != 429 {
		t.Fatal("accepted 21st report in 24 hours", w.Code, w.Body)
	}
	if w := add(0); w.Code != 200 || decode[contracts.Correction](t, w).ID != id {
		t.Fatal("duplicate denied at quota", w.Code, w.Body)
	}
	if got := decode[[]contracts.Correction](t, correctionHTTP(f, path, "", reader, u.ID)); len(got) != 20 {
		t.Fatal("unexpected report count", len(got))
	}
	age(25)
	if w := add(200); w.Code != 200 {
		t.Fatal("quota did not expire", w.Code, w.Body)
	}
}
