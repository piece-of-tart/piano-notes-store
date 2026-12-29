package market

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"

	"piano/contracts"
)

func TestCredentials(t *testing.T) {
	c := credentials{Email: "  Demo@example.org  ", Password: "keyboard"}
	if err := c.validate(); err != nil || c.Email != "demo@example.org" || c.Name != "demo" {
		t.Fatal(c, err)
	}
	for _, invalid := range []credentials{
		{Email: "no-address", Password: "keyboard"},
		{Email: "A <demo@example.org>", Password: "keyboard"},
		{Email: "demo@example.org", Password: "abc"},
		{Email: "demo@example.org", Password: strings.Repeat("x", 73)},
	} {
		if invalid.validate() == nil {
			t.Errorf("accepted %+v", invalid)
		}
	}
}

func TestSignatureCoversWholeBody(t *testing.T) {
	p := testProvider{key: []byte("example secret")}
	body := []byte(`{"eventId":"1","orderId":"2","amount":3100,"currency":"RUB","status":"paid"}`)
	sig := p.sign(body)
	if _, err := p.verify(body, sig); err != nil {
		t.Fatal(err)
	}
	if _, err := p.verify(append(body, ' '), sig); err == nil {
		t.Fatal("accepted modified body")
	}
	if _, err := (testProvider{}).verify(body, sig); err == nil {
		t.Fatal("accepted empty key")
	}
}

func TestBlockForeignForms(t *testing.T) {
	r := httptest.NewRequest(http.MethodPost, "http://demo.example/api/register", nil)
	r.Header.Set("Origin", "https://elsewhere.example")
	if sameOrigin(r) {
		t.Fatal("accepted cross-origin form")
	}
	r.Header.Set("Origin", "http://demo.example")
	if !sameOrigin(r) {
		t.Fatal("rejected local form")
	}
}

type testFiles string

func (d testFiles) Put(_ context.Context, key string, body []byte) error {
	path := filepath.Join(string(d), key)
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	return os.WriteFile(path, body, 0600)
}
func (d testFiles) Get(_ context.Context, key string) ([]byte, error) {
	return os.ReadFile(filepath.Join(string(d), key))
}

type fixture struct {
	*Server
	mux *http.ServeMux
}

// Each test exercises real PostgreSQL locks, constraints and transactions in its
// own schema, without using or resetting public data on the development server.
func openFixture(t *testing.T) *fixture {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set TEST_DATABASE_URL to run PostgreSQL tests")
	}
	cfg, err := pgx.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	schema := "market_test_" + randomID()
	cfg.RuntimeParams["search_path"] = schema
	db := stdlib.OpenDB(*cfg)
	ctx := t.Context()
	if _, err = db.ExecContext(ctx, "CREATE SCHEMA "+schema); err != nil {
		db.Close()
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := db.Exec("DROP SCHEMA " + schema + " CASCADE"); err != nil {
			t.Error(err)
		}
		db.Close()
	})
	server := New(db, testFiles(t.TempDir()), "market-tests")
	for range 2 {
		if err := server.Migrate(ctx); err != nil {
			t.Fatal(err)
		}
	}
	mux := http.NewServeMux()
	server.Routes(mux)
	return &fixture{Server: server, mux: mux}
}

func (f *fixture) request(t *testing.T, method, path, body string, ck *http.Cookie, status int) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest(method, "/api/"+path, strings.NewReader(body))
	if ck != nil {
		r.AddCookie(ck)
	}
	w := httptest.NewRecorder()
	f.mux.ServeHTTP(w, r)
	if w.Code != status {
		t.Fatalf("%s %s => %d %s, expected %d", method, path, w.Code, w.Body.String(), status)
	}
	return w
}

func decode[T any](t *testing.T, w *httptest.ResponseRecorder) T {
	t.Helper()
	var value T
	if err := json.Unmarshal(w.Body.Bytes(), &value); err != nil {
		t.Fatal(err)
	}
	return value
}

func (f *fixture) as(t *testing.T, role string) (*contracts.User, *http.Cookie) {
	t.Helper()
	return f.asEmail(t, role, role+"@example.org")
}

func (f *fixture) asEmail(t *testing.T, role, email string) (*contracts.User, *http.Cookie) {
	t.Helper()
	u, err := f.Seed(t.Context(), email, "Test "+role, "test-password", role)
	if err != nil {
		t.Fatal(err)
	}
	res := f.request(t, "POST", "login", fmt.Sprintf(`{"email":"%s","password":"test-password"}`, email), nil, 200)
	return u, res.Result().Cookies()[0]
}

func TestAccounts(t *testing.T) {
	f := openFixture(t)
	body := `{"email":"Demo@example.org","password":"keyboard"}`
	f.request(t, "POST", "register", `{"email":"demo@example.org","password":"keyboard","role":"seller"}`, nil, 400)
	w := f.request(t, "POST", "register", body, nil, 200)
	ck := w.Result().Cookies()[0]
	if !ck.HttpOnly || decode[contracts.User](t, w).Role != "buyer" {
		t.Fatal("registration policy")
	}
	f.request(t, "POST", "register", body, nil, 409)
	f.request(t, "GET", "studio", "", ck, 403)
	f.request(t, "POST", "scores/x/approve", "", ck, 403)
	f.request(t, "POST", "logout", "", ck, 200)
	f.request(t, "GET", "library", "", ck, 401)
	ck = f.request(t, "POST", "login", body, nil, 200).Result().Cookies()[0]
	if err := f.Grant(t.Context(), "demo@example.org", "seller"); err != nil {
		t.Fatal(err)
	}
	f.request(t, "GET", "studio", "", ck, 401)
	ck = f.request(t, "POST", "login", body, nil, 200).Result().Cookies()[0]
	f.request(t, "GET", "studio", "", ck, 200)
}

func TestSeededRoleIsFixed(t *testing.T) {
	f := openFixture(t)
	user, ck := f.asEmail(t, "buyer", "buyer@piano.test")
	if err := f.Grant(t.Context(), " BUYER@piano.test ", "seller"); err == nil || !strings.Contains(err.Error(), "демо-аккаунта") {
		t.Fatalf("expected a clear demo role error, got %v", err)
	}
	if got := decode[contracts.User](t, f.request(t, "GET", "me", "", ck, 200)); got != *user {
		t.Fatalf("attempted role change altered demo session: %+v", got)
	}
	again, err := f.Seed(t.Context(), user.Email, user.Name, "test-password", "buyer")
	if err != nil || *again != *user {
		t.Fatalf("reseeding demo buyer: %+v, %v", again, err)
	}
}

func (f *fixture) postScore(t *testing.T, ck *http.Cookie, id, workID string, files bool, status int) contracts.Score {
	t.Helper()
	return f.postEdition(t, ck, id, workID, "Клавир", "56000", files, status)
}

func (f *fixture) postEdition(t *testing.T, ck *http.Cookie, id, workID, title, price string, files bool, status int, genres ...string) contracts.Score {
	t.Helper()
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	for k, v := range map[string]string{"id": id, "workId": workID, "title": title, "composer": "Композитор", "arranger": "Автор", "cover": "1", "level": "2", "price": price, "rights": "true"} {
		if err := form.WriteField(k, v); err != nil {
			t.Fatal(err)
		}
	}
	for _, genre := range genres {
		if err := form.WriteField("genres", genre); err != nil {
			t.Fatal(err)
		}
	}
	if files {
		for _, k := range []string{"pdf", "midi"} {
			w, err := form.CreateFormFile(k, k)
			if err != nil {
				t.Fatal(err)
			}
			if _, err = w.Write([]byte("test " + k)); err != nil {
				t.Fatal(err)
			}
		}
	}
	if err := form.Close(); err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest("POST", "/api/scores", &body)
	r.Header.Set("Content-Type", form.FormDataContentType())
	r.AddCookie(ck)
	w := httptest.NewRecorder()
	f.mux.ServeHTTP(w, r)
	if w.Code != status {
		t.Fatalf("upload: %d %s, expected %d", w.Code, w.Body.String(), status)
	}
	if status != 200 {
		return contracts.Score{}
	}
	return decode[contracts.Score](t, w)
}

func TestEditReadyEdition(t *testing.T) {
	f := openFixture(t)
	ctx := t.Context()
	owner, seller := f.as(t, "seller")
	_, other := f.asEmail(t, "seller", "other@example.org")
	edition := f.postScore(t, seller, "", "", true, 200)
	submit := "scores/" + edition.ID + "/submit"
	first, err := f.Claim(ctx)
	if err != nil || first == nil {
		t.Fatal(first, err)
	}
	f.postScore(t, seller, edition.ID, "", false, 409)
	originalKeys := contracts.Keyboard{Low: 0, High: 127}
	if err := f.Complete(ctx, first, 3, 24000, 6000, &originalKeys, ""); err != nil {
		t.Fatal(err)
	}

	f.postScore(t, other, edition.ID, "", false, 404)
	f.postScore(t, seller, edition.ID, "another-work", false, 409)
	edited := f.postEdition(t, seller, edition.ID, "", "Этюд", "12550", false, 200)
	if edited.ID != edition.ID || edited.WorkID != edition.WorkID || edited.State != "ready" ||
		edited.Title != "Этюд" || edited.Price != 12550 || edited.Pages != 3 ||
		edited.DurationMs != 24000 || edited.PreviewMs != 6000 || edited.Keyboard == nil || *edited.Keyboard != originalKeys {
		t.Fatalf("unexpected metadata edit: %+v", edited)
	}
	if prefix, full, err := f.Access(ctx, owner, edition.ID); err != nil || !full || prefix != first.Prefix {
		t.Fatal(prefix, full, err)
	}
	if next, err := f.Claim(ctx); err != nil || next != nil {
		t.Fatal(next, err)
	}

	replaced := f.postScore(t, seller, edition.ID, edition.WorkID, true, 200)
	if replaced.ID != edition.ID || replaced.State != "processing" ||
		replaced.Pages != 0 || replaced.DurationMs != 0 || replaced.PreviewMs != 0 || replaced.Keyboard != nil {
		t.Fatalf("unexpected file replacement: %+v", replaced)
	}
	if _, _, err := f.Access(ctx, owner, edition.ID); err == nil {
		t.Fatal("files exposed before processing")
	}
	f.request(t, "POST", submit, "{}", seller, 409)
	next, err := f.Claim(ctx)
	if err != nil || next == nil || next.Prefix == first.Prefix {
		t.Fatal(next, err)
	}
	newKeys := contracts.Keyboard{Low: 36, High: 96}
	if err := f.Complete(ctx, next, 4, 48000, 12000, &newKeys, ""); err != nil {
		t.Fatal(err)
	}
	if err := f.Complete(ctx, first, 3, 24000, 6000, &originalKeys, ""); err != nil {
		t.Fatal(err)
	}
	ready, err := f.getScore(ctx, owner, edition.ID)
	if err != nil || ready.Keyboard == nil || *ready.Keyboard != newKeys {
		t.Fatalf("stale keyboard after replacement: %+v, %v", ready.Keyboard, err)
	}
	f.request(t, "POST", submit, "{}", seller, 200)
	f.postScore(t, seller, edition.ID, "", false, 409)
	f.postScore(t, seller, edition.ID, "", true, 409)
}

func TestCorrectRejectedMetadata(t *testing.T) {
	f := openFixture(t)
	ctx := t.Context()
	owner, seller := f.as(t, "seller")
	_, mod := f.as(t, "moderator")
	edition := f.postScore(t, seller, "", "", true, 200)
	job, err := f.Claim(ctx)
	if err != nil || job == nil {
		t.Fatal(job, err)
	}
	if err = f.Complete(ctx, job, 4, 42000, 10500, nil, ""); err != nil {
		t.Fatal(err)
	}
	path := "scores/" + edition.ID
	f.request(t, "POST", path+"/submit", "{}", seller, 200)
	f.request(t, "POST", path+"/reject", `{"reason":"Уточните название"}`, mod, 200)
	edited := f.postEdition(t, seller, edition.ID, edition.WorkID, "Этюд", "12550", false, 200)
	if edited.Title != "Этюд" || edited.Price != 12550 || edited.State != "ready" || edited.Reason != "" ||
		edited.Pages != 4 || edited.DurationMs != 42000 || edited.PreviewMs != 10500 {
		t.Fatalf("metadata-only correction lost processed files: %+v", edited)
	}
	if prefix, full, err := f.Access(ctx, owner, edition.ID); err != nil || !full || prefix != job.Prefix {
		t.Fatal(prefix, full, err)
	}
	if next, err := f.Claim(ctx); err != nil || next != nil {
		t.Fatal(next, err)
	}
	f.request(t, "POST", path+"/submit", "{}", seller, 200)
	f.request(t, "POST", path+"/approve", "{}", mod, 200)
}

func TestEditorialLifecycle(t *testing.T) {
	f := openFixture(t)
	ctx := t.Context()
	owner, seller := f.as(t, "seller")
	otherSeller, other := f.asEmail(t, "seller", "second@example.org")
	_, mod := f.as(t, "moderator")
	buyer, customer := f.as(t, "buyer")
	v := f.postScore(t, seller, "", "", false, 200)
	url := "scores/" + v.ID
	if v.State != "draft" {
		t.Fatal(v)
	}
	f.request(t, "GET", url, "", nil, 404)
	f.postScore(t, other, v.ID, "", true, 404)
	f.request(t, "POST", url+"/submit", "", seller, 409)
	v = f.postScore(t, seller, v.ID, "", true, 200)
	if v.State != "processing" {
		t.Fatal(v)
	}
	if n, _, err := f.Metrics(ctx); err != nil || n != 1 {
		t.Fatal(n, err)
	}
	task, err := f.Claim(ctx)
	if err != nil || task == nil {
		t.Fatal(task, err)
	}
	if second, err := f.Claim(ctx); err != nil || second != nil {
		t.Fatal(second, err)
	}
	if _, err := f.db.ExecContext(ctx, "UPDATE scores SET lease_until=now()-interval '1 second' WHERE id=$1", v.ID); err != nil {
		t.Fatal(err)
	}
	abandoned := task
	task, err = f.Claim(ctx)
	if err != nil || task == nil || task.Prefix != abandoned.Prefix || task.lease == abandoned.lease {
		t.Fatal(task, err)
	}
	if err = f.Complete(ctx, abandoned, 3, 20000, 5000, nil, ""); err != nil {
		t.Fatal(err)
	}
	if err := f.Complete(ctx, task, 0, 0, 0, nil, "Неверный MIDI"); err != nil {
		t.Fatal(err)
	}
	// Simulate redelivery of an old message after another upload.
	if v = f.postScore(t, seller, v.ID, "", true, 200); v.State != "processing" {
		t.Fatal(v)
	}
	if err := f.Complete(ctx, task, 3, 20000, 5000, nil, ""); err != nil {
		t.Fatal(err)
	}
	process := func() {
		t.Helper()
		job, err := f.Claim(ctx)
		if err != nil || job == nil || job.Prefix == task.Prefix {
			t.Fatal(job, err)
		}
		if err := f.Complete(ctx, job, 3, 20000, 5000, nil, ""); err != nil {
			t.Fatal(err)
		}
		f.request(t, "POST", url+"/submit", "{}", seller, 200)
	}
	process()
	f.request(t, "POST", url+"/reject", `{"reason":"Ошибка"}`, mod, 200)
	f.postScore(t, seller, v.ID, "", true, 200)
	process()
	f.request(t, "GET", url, "", customer, 404)
	if _, _, err := f.Access(ctx, buyer, v.ID); err == nil {
		t.Fatal("hidden preview")
	}
	v = decode[contracts.Score](t, f.request(t, "POST", url+"/approve", "{}", mod, 200))
	if len(v.History) != 7 || v.State != "published" {
		t.Fatal(v)
	}
	f.postScore(t, seller, v.ID, "", true, 409)
	if _, full, err := f.Access(ctx, owner, v.ID); err != nil || !full {
		t.Fatal(full, err)
	}
	if _, full, err := f.Access(ctx, otherSeller, v.ID); err != nil || full {
		t.Fatal(full, err)
	}
	f.postScore(t, other, "", v.WorkID, true, 404)
	if prefix, full, err := f.Access(ctx, nil, v.ID); err != nil || full || prefix == "" {
		t.Fatal(prefix, full, err)
	}
	f.request(t, "GET", "studio", "", seller, 200)
	f.request(t, "GET", "moderation", "", mod, 200)
	for _, path := range []string{"scores", "scores?level=2&maxPrice=56000&sort=new", "scores?q=АВТОР&sort=asc", "scores?q=композитор&sort=desc"} {
		result := decode[struct {
			Items []contracts.Score
			Total int
		}](t, f.request(t, "GET", path, "", nil, 200))
		if result.Total != 1 || len(result.Items) != 1 || len(result.Items[0].History) != 0 || result.Items[0].Owned {
			t.Fatalf("%s: %+v", path, result)
		}
	}
	first := v
	v = f.postScore(t, seller, "", first.WorkID, true, 200)
	url = "scores/" + v.ID
	process()
	f.request(t, "GET", "scores/"+first.ID, "", nil, 200)
	f.request(t, "POST", url+"/approve", "{}", mod, 200)
	f.request(t, "GET", "scores/"+first.ID, "", nil, 404)
	f.request(t, "POST", url+"/unlist", `{"reason":"Отзыв"}`, mod, 200)
	f.request(t, "GET", url, "", nil, 404)
}

func TestParallelCheckout(t *testing.T) {
	f := openFixture(t)
	ctx := t.Context()
	seller, ck := f.as(t, "seller")
	buyer, _ := f.as(t, "buyer")
	_, mod := f.as(t, "moderator")
	v := contracts.Score{ID: "first", Title: "Prelude", Composer: "Tutor", Level: 1, Cover: 2, Price: 15000, Pages: 2, DurationMs: 50000, PreviewMs: 12500}
	for range 2 {
		if err := f.PublishDemo(ctx, seller.ID, v, "exercise"); err != nil {
			t.Fatal(err)
		}
	}

	// Multiple attempts, across multiple tabs, share a pending payment.
	const tries = 8
	results := make(chan contracts.Order, tries)
	for i := range tries {
		go func() {
			body := fmt.Sprintf(`{"scoreId":"first","key":"checkout-%d"}`, i%3)
			req := httptest.NewRequest("POST", "/api/orders", strings.NewReader(body))
			result, err := f.createOrder(httptest.NewRecorder(), req, buyer)
			if err != nil {
				t.Error(err)
				results <- contracts.Order{}
				return
			}
			results <- result.(contracts.Order)
		}()
	}
	var orderID string
	for range tries {
		o := <-results
		if o.Status != "pending" || o.Amount != v.Price || orderID != "" && o.ID != orderID {
			t.Error(o)
		}
		orderID = o.ID
	}
	if _, full, err := f.Access(ctx, buyer, v.ID); full || err != nil {
		t.Fatal(full, err)
	}
	body, err := json.Marshal(paymentEvent{EventID: "deposit", OrderID: orderID, Amount: v.Price, Currency: "RUB", Status: "paid"})
	if err != nil {
		t.Fatal(err)
	}
	errs := make(chan error, tries)
	for range tries {
		go func() { errs <- f.acceptPayment(ctx, body, f.provider.sign(body)) }()
	}
	for range tries {
		if err := <-errs; err != nil {
			t.Error(err)
		}
	}
	f.request(t, "POST", "scores/first/unlist", `{"reason":"Отзыв издания"}`, mod, 200)
	if _, full, err := f.Access(ctx, buyer, v.ID); !full || err != nil {
		t.Fatal(full, err)
	}
	if _, _, err := f.Access(ctx, nil, v.ID); err == nil {
		t.Fatal("unlisted preview")
	}
	if sales := decode[[]contracts.Order](t, f.request(t, "GET", "sales", "", ck, 200)); len(sales) != 1 || sales[0].ID != orderID {
		t.Fatal(sales)
	}
}
