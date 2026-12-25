//go:build integration

package market

import (
	"crypto/sha256"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"piano/contracts"
)

func adminFixture(t *testing.T, f *fixture, email string) (*contracts.User, *http.Cookie) {
	t.Helper()
	body := fmt.Sprintf(`{"email":%q,"password":"test-password"}`, email)
	reg := f.request(t, "POST", "register", body, nil, 200)
	if err := f.Grant(t.Context(), email, "admin"); err != nil {
		t.Fatal(err)
	}
	f.request(t, "GET", "admin/users", "", reg.Result().Cookies()[0], 401)
	res := f.request(t, "POST", "login", body, nil, 200)
	user := decode[contracts.User](t, res)
	if user.Role != "admin" {
		t.Fatal("administrator grant was not applied")
	}
	return &user, res.Result().Cookies()[0]
}

func adminRequest(t *testing.T, f *fixture, method, path, body string, actor *contracts.User, cookie *http.Cookie, status int) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest(method, "/api/"+path, strings.NewReader(body))
	if actor != nil {
		r.Header.Set("X-Piano-Account", actor.ID)
	}
	if cookie != nil {
		r.AddCookie(cookie)
	}
	w := httptest.NewRecorder()
	f.mux.ServeHTTP(w, r)
	if w.Code != status {
		t.Fatalf("%s %s => %d %s, expected %d", method, path, w.Code, w.Body.String(), status)
	}
	return w
}

const promoteBuyer = `{"role":"seller","disabled":false,"previousRole":"buyer","previousDisabled":false}`

func TestAdminUsersPermissionsAndPages(t *testing.T) {
	f := openFixture(t)
	ctx := t.Context()
	if _, err := f.Seed(ctx, "test@example.org", "Demo", "test-password", "admin"); err == nil {
		t.Fatal("demo admin accepted")
	}
	f.request(t, "POST", "register", `{"email":"test@example.org","password":"test-password","role":"admin"}`, nil, 400)
	admin, cookie := adminFixture(t, f, "operator@example.org")
	mod, moderator := f.as(t, "moderator")
	f.request(t, "GET", "admin/users", "", nil, 401)
	f.request(t, "GET", "admin/users", "", moderator, 403)
	f.request(t, "GET", "moderation", "", cookie, 403)
	adminRequest(t, f, "GET", "admin/users", "", mod, cookie, 409)
	adminRequest(t, f, "POST", "admin/users/"+mod.ID, promoteBuyer, nil, cookie, 409)
	adminRequest(t, f, "POST", "admin/users/"+mod.ID, promoteBuyer, admin, cookie, 403)
	adminRequest(t, f, "POST", "admin/users/"+admin.ID, promoteBuyer, admin, cookie, 403)
	adminRequest(t, f, "POST", "admin/users/missing", promoteBuyer, admin, cookie, 404)
	if err := f.Grant(ctx, mod.Email, "admin"); err == nil {
		t.Fatal("CLI changed a demo role")
	}
	if _, err := f.db.ExecContext(ctx, `
		INSERT INTO users(email,name,password_hash,role)
		SELECT 'reader'||lpad(n::text,2,'0')||'@example.org',
			CASE WHEN n=1 THEN 'Jane 100%' ELSE 'Reader' END,'test','buyer'
		FROM generate_series(1,21) n`); err != nil {
		t.Fatal(err)
	}
	list := func(query string) adminList[adminUser] {
		t.Helper()
		w := f.request(t, "GET", "admin/users?"+query, "", cookie, 200)
		if strings.Contains(w.Body.String(), "password") || strings.Contains(w.Body.String(), "token") {
			t.Fatal("sensitive account field in response")
		}
		return decode[adminList[adminUser]](t, w)
	}
	if got := list("role=buyer"); got.Page != 1 || got.Total != 21 || len(got.Items) != 20 || got.Items[0].Email != "reader01@example.org" {
		t.Fatalf("unexpected first page: %+v", got)
	}
	if got := list("role=buyer&page=2&q=READER"); got.Page != 2 || got.Total != 21 || len(got.Items) != 1 || got.Items[0].Email != "reader21@example.org" {
		t.Fatalf("unexpected second page: %+v", got)
	}
	if got := list("role=buyer&page=3"); got.Total != 21 || got.Items == nil || len(got.Items) != 0 {
		t.Fatalf("unexpected empty page: %+v", got)
	}
	if got := list("q=%25"); len(got.Items) != 1 || got.Items[0].Name != "Jane 100%" {
		t.Fatalf("name search treated a literal as a wildcard: %+v", got)
	}
	if got := list("role=moderator"); len(got.Items) != 1 || !got.Items[0].Seeded {
		t.Fatalf("missing seeded moderator: %+v", got)
	}
	for _, query := range []string{"role=invalid", "role=admin&role=buyer", "page=0", "q=%00"} {
		f.request(t, "GET", "admin/users?"+query, "", cookie, 400)
	}
}

func TestAdminUsersRevokeSessionsAndAudit(t *testing.T) {
	f := openFixture(t)
	ctx := t.Context()
	admin, cookie := adminFixture(t, f, "operator@example.org")
	body := `{"email":"person@example.org","password":"test-password"}`
	reg := f.request(t, "POST", "register", body, nil, 200)
	buyer := decode[contracts.User](t, reg)
	first := reg.Result().Cookies()[0]
	second := f.request(t, "POST", "login", body, nil, 200).Result().Cookies()[0]
	path := "admin/users/" + buyer.ID
	update := func(body string, status int) *httptest.ResponseRecorder {
		t.Helper()
		return adminRequest(t, f, "POST", path, body, admin, cookie, status)
	}
	result := decode[adminUser](t, update(promoteBuyer, 200))
	if result.Role != "seller" || result.ID != buyer.ID || result.Email != buyer.Email || result.Seeded || result.Disabled {
		t.Fatalf("unexpected response: %+v", result)
	}
	update(promoteBuyer, 409)
	for _, revoked := range []*http.Cookie{first, second} {
		f.request(t, "GET", "library", "", revoked, 401)
	}
	seller := f.request(t, "POST", "login", body, nil, 200).Result().Cookies()[0]
	update(`{"role":"seller","disabled":false,"previousRole":"seller","previousDisabled":false}`, 200)
	f.request(t, "GET", "studio", "", seller, 200)
	update(`{"role":"seller","disabled":true,"previousRole":"seller","previousDisabled":false}`, 200)
	update(`{"role":"buyer","disabled":false,"previousRole":"seller","previousDisabled":false}`, 409)
	f.request(t, "POST", "login", body, nil, 401)
	if got := f.request(t, "GET", "me", "", seller, 200); strings.TrimSpace(got.Body.String()) != "null" {
		t.Fatalf("blocked session still valid: %s", got.Body)
	}
	// A v5 API still running during a rolling update would attempt this
	// insert even after a block. It must not be able to issue the token.
	var revoked bool
	if err := f.db.QueryRowContext(ctx, "SELECT NOT EXISTS(SELECT FROM sessions WHERE user_id=$1)", buyer.ID).Scan(&revoked); err != nil || !revoked {
		t.Fatalf("session was not deleted when blocking: %v", err)
	}
	hash := sha256.Sum256([]byte(seller.Value))
	if _, err := f.db.ExecContext(ctx, "INSERT INTO sessions VALUES($1,$2,now()+interval '1 hour')", hash[:], buyer.ID); err == nil {
		t.Fatal("old API inserted a session for a disabled account")
	}
	f.request(t, "GET", "library", "", seller, 401)
	if err := f.Grant(ctx, buyer.Email, "buyer"); err != nil {
		t.Fatal(err)
	}
	f.request(t, "POST", "login", body, nil, 401)
	update(`{"role":"buyer","disabled":false,"previousRole":"buyer","previousDisabled":true}`, 200)
	f.request(t, "GET", "library", "", seller, 401)
	f.request(t, "POST", "login", body, nil, 200)
	var correct bool
	if err := f.db.QueryRowContext(ctx, `
		SELECT count(*)=5 AND count(*) FILTER(WHERE actor_id IS NULL)=2
			AND count(*) FILTER(WHERE actor_id=$1 AND target=$2)=3
			AND bool_and(action='account.update' AND detail<>'' AND strpos(detail,'@')=0)
		FROM admin_events`, admin.ID, buyer.ID).Scan(&correct); err != nil || !correct {
		t.Fatalf("unexpected audit for CLI and UI changes: %v", err)
	}
}

func TestAdminUsersFailedAuditRollsBackAccess(t *testing.T) {
	f := openFixture(t)
	admin, cookie := adminFixture(t, f, "operator@example.org")
	reg := f.request(t, "POST", "register", `{"email":"buyer@example.org","password":"test-password"}`, nil, 200)
	buyer := decode[contracts.User](t, reg)
	if _, err := f.db.ExecContext(t.Context(), "ALTER TABLE admin_events ADD CHECK(actor_id IS NULL)"); err != nil {
		t.Fatal(err)
	}
	adminRequest(t, f, "POST", "admin/users/"+buyer.ID, promoteBuyer, admin, cookie, 500)
	if got := decode[contracts.User](t, f.request(t, "GET", "me", "", reg.Result().Cookies()[0], 200)); got != buyer {
		t.Fatalf("account or session changed despite audit error: %+v", got)
	}
}

func TestAdminUsersConcurrentGrantsAndStaleAuthority(t *testing.T) {
	f := openFixture(t)
	ctx := t.Context()
	a, _ := adminFixture(t, f, "one@example.org")
	b, _ := adminFixture(t, f, "two@example.org")
	start := make(chan struct{})
	type outcome struct {
		account *contracts.User
		err     error
	}
	results := make(chan outcome, 2)
	for _, user := range []*contracts.User{a, b} {
		go func() {
			<-start
			results <- outcome{user, f.Grant(ctx, user.Email, "buyer")}
		}()
	}
	close(start)
	winner, last := <-results, <-results
	if winner.err != nil {
		winner, last = last, winner
	}
	var refusal failure
	if winner.err != nil || !errors.As(last.err, &refusal) || refusal.code != 409 {
		t.Fatalf("concurrent grants: %v, %v", winner.err, last.err)
	}
	// Simulate a request that authenticated just before losing its role.
	block := true
	change := accountChange{Role: "admin", Disabled: &block, PreviousRole: "admin", PreviousDisabled: new(bool)}
	if _, err := f.updateAccount(ctx, winner.account.ID, last.account.ID, change); !errors.Is(err, forbidden) {
		t.Fatalf("former admin mutated another account: %v", err)
	}
}

func TestAdminUsersConcurrentEdits(t *testing.T) {
	f := openFixture(t)
	ctx := t.Context()
	actor, _ := adminFixture(t, f, "operator@example.org")
	reg := f.request(t, "POST", "register", `{"email":"reader@example.org","password":"test-password"}`, nil, 200)
	target := decode[contracts.User](t, reg)
	start := make(chan struct{})
	results := make(chan error, 2)
	for _, role := range []string{"seller", "moderator"} {
		go func() {
			<-start
			_, err := f.updateAccount(ctx, actor.ID, target.ID, accountChange{
				Role: role, Disabled: new(bool), PreviousRole: "buyer", PreviousDisabled: new(bool),
			})
			results <- err
		}()
	}
	close(start)
	first, second := <-results, <-results
	if first != nil {
		first, second = second, first
	}
	if first != nil || !errors.Is(second, conflict) {
		t.Fatalf("concurrent changes: %v, %v", first, second)
	}
	var events int
	if err := f.db.QueryRowContext(ctx, "SELECT count(*) FROM admin_events WHERE target=$1", target.ID).Scan(&events); err != nil || events != 1 {
		t.Fatalf("want exactly one committed change, got %d: %v", events, err)
	}
}

func TestAdminUsersRejectStaleLoginAfterGrant(t *testing.T) {
	f := openFixture(t)
	ctx := t.Context()
	response := f.request(t, "POST", "register", `{"email":"reader@example.org","password":"test-password"}`, nil, 200)
	snapshot := accountSnapshot{User: decode[contracts.User](t, response)}
	if err := f.db.QueryRowContext(ctx, "SELECT xmin::text FROM users WHERE id=$1", snapshot.ID).Scan(&snapshot.version); err != nil {
		t.Fatal(err)
	}
	// Both commits occur while a login is verifying its password. The final
	// role is identical, but neither a stale login nor an old cookie is valid.
	for _, role := range []string{"seller", "buyer"} {
		if err := f.Grant(ctx, snapshot.Email, role); err != nil {
			t.Fatal(err)
		}
	}
	w := httptest.NewRecorder()
	err := f.startSession(w, httptest.NewRequest("POST", "/api/login", nil), &snapshot)
	if !errors.Is(err, badCredentials) || w.Header().Get("Set-Cookie") != "" {
		t.Fatalf("stale login accepted: %v", err)
	}
	f.request(t, "GET", "library", "", response.Result().Cookies()[0], 401)
}

func TestAdminUsersRejectResidualSession(t *testing.T) {
	f := openFixture(t)
	reg := f.request(t, "POST", "register", `{"email":"reader@example.org","password":"test-password"}`, nil, 200)
	account := decode[contracts.User](t, reg)
	// Simulate restoring an inconsistent snapshot: the session still exists,
	// but the account is now disabled. Lookup must independently reject it.
	if _, err := f.db.ExecContext(t.Context(), "UPDATE users SET disabled=true WHERE id=$1", account.ID); err != nil {
		t.Fatal(err)
	}
	f.request(t, "GET", "library", "", reg.Result().Cookies()[0], 401)
}
