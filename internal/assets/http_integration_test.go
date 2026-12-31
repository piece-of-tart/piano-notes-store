//go:build integration

package assets

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"piano/contracts"
)

func TestAssetWritesRecheckModerator(t *testing.T) {
	s, store := libraryFixture(t)
	ctx := t.Context()
	mux := http.NewServeMux()
	// Model a request that passed authentication just before access changed.
	s.Routes(mux, func(*http.Request) *contracts.User {
		return &contracts.User{ID: "moderator", Role: "moderator"}
	})
	send := func(r *http.Request, want int) {
		t.Helper()
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, r)
		if w.Code != want {
			t.Fatalf("%s: got %d, want %d: %s", r.URL.Path, w.Code, want, w.Body)
		}
	}
	png := samplePNG(t, 32, 24)
	store.afterPut = func() {
		if _, err := s.db.ExecContext(ctx, "UPDATE users SET disabled=true WHERE id='moderator'"); err != nil {
			t.Fatal(err)
		}
	}
	send(uploadRequest(t, png), http.StatusForbidden)
	store.afterPut = nil
	var count int
	if err := s.db.QueryRowContext(ctx, "SELECT count(*) FROM media_assets").Scan(&count); err != nil || count != 0 || len(store.files) != 1 {
		t.Fatalf("blocked upload: %d rows, %d objects, err %v", count, len(store.files), err)
	}
	if _, err := s.db.ExecContext(ctx, "UPDATE media_cleanup SET remove_after=now()"); err != nil {
		t.Fatal(err)
	}
	processOne(t, s)
	if len(store.files) != 0 {
		t.Fatal("blocked upload was not collected")
	}

	if err := s.Seed(ctx, 70, "original", "portrait", png); err != nil {
		t.Fatal(err)
	}
	edit := func() *http.Request {
		return httptest.NewRequestWithContext(ctx, "POST", "/api/assets/70/edit", strings.NewReader(`{"name":"new","alt":""}`))
	}
	send(edit(), http.StatusForbidden)
	if _, err := s.db.ExecContext(ctx, "UPDATE users SET disabled=false,role='buyer' WHERE id='moderator'"); err != nil {
		t.Fatal(err)
	}
	send(edit(), http.StatusForbidden)
	if got, err := s.get(ctx, 70); err != nil || got.Name != "original" {
		t.Fatalf("unauthorized edit: %+v, %v", got, err)
	}
	if _, err := s.db.ExecContext(ctx, "UPDATE users SET role='moderator' WHERE id='moderator'"); err != nil {
		t.Fatal(err)
	}
	send(edit(), http.StatusOK)
	send(uploadRequest(t, png), http.StatusAccepted)
}
