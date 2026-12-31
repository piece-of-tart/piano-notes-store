//go:build integration

package market

import (
	"bytes"
	"context"
	"maps"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"piano/contracts"
)

func TestCatalogArrangements(t *testing.T) {
	f := openFixture(t)
	seller, _ := f.as(t, "seller")
	_, moderator := f.as(t, "moderator")
	versions := []contracts.Arrangement{
		{ID: "easy", Level: 1, Arranger: "Starter", Pages: 1, DurationMs: 20000, Keyboard: &contracts.Keyboard{Low: 45, High: 72}},
		{ID: "medium", Level: 2, Arranger: "Study", Price: 200, Pages: 4, DurationMs: 191106, Keyboard: &contracts.Keyboard{Low: 35, High: 85}},
		{ID: "main", Level: 3, Original: true, Price: 300, Pages: 4, DurationMs: 145229},
	}
	publish := func(a contracts.Arrangement, parent string) {
		t.Helper()
		v := contracts.Score{
			ID: a.ID, WorkID: "work-" + a.ID, Title: "Piano", Composer: "Tutor",
			Level: a.Level, Price: a.Price, Arranger: a.Arranger, Cover: 1,
			Genres: metadata(t).Tags(18), Pages: a.Pages, DurationMs: a.DurationMs, Keyboard: a.Keyboard, PreviewMs: 5000,
		}
		if err := f.PublishDemoArrangement(t.Context(), seller.ID, v, a.ID, parent); err != nil {
			t.Fatal(err)
		}
	}
	publish(versions[2], "")
	publish(versions[1], "work-main")
	publish(versions[0], "work-main")
	// Identical titles and composers alone should never merge two works.
	publish(contracts.Arrangement{ID: "other", Level: 3, Price: 100, Pages: 1, DurationMs: 20000}, "")

	check := func(query string, total int, want string) {
		t.Helper()
		page := decode[struct {
			Items []contracts.Score
			Total int
		}](t, f.request(t, "GET", "scores?"+query, "", nil, 200))
		var ids []string
		for _, score := range page.Items {
			ids = append(ids, score.ID)
			if score.Owned != (score.ID == "easy") {
				t.Errorf("shared access between different editions: %+v", score)
			}
		}
		if page.Total != total || strings.Join(ids, ",") != want {
			t.Fatalf("%s: got %v total %d, want %s total %d", query, ids, page.Total, want, total)
		}
	}
	check("sort=asc", 2, "other,main")
	check("sort=asc&limit=1&page=2", 2, "main")
	check("level=1&genre=horror", 1, "easy")
	check("arranged=true", 1, "main")
	check("arranged=false&sort=asc", 2, "other,main")
	check("arranged=true&level=1&maxPrice=0", 1, "easy")
	f.request(t, "GET", "scores?arranged=x", "", nil, 400)
	f.request(t, "GET", "scores?arranged=true&arranged=false", "", nil, 400)
	check("level=2", 1, "medium")
	check("maxPrice=0", 1, "easy")
	check("q=study", 1, "medium")
	check("ids=medium,main,easy&sort=selection", 3, "medium,main,easy")
	check("ids=medium,main,easy&sort=selection&level=2", 1, "medium")

	// A later arrangement and an unrelated piece share a release time.
	// The undated edition must come last both within its family and by ID list.
	if _, err := f.db.ExecContext(t.Context(), `
		UPDATE scores SET published_at=CASE id
			WHEN 'easy' THEN NULL
			WHEN 'main' THEN TIMESTAMPTZ '2026-01-01 10:00+00'
			ELSE TIMESTAMPTZ '2026-01-02 10:00+00' END`); err != nil {
		t.Fatal(err)
	}
	check("sort=new", 2, "medium,other")
	check("sort=new&limit=1&page=2", 2, "other")
	check("sort=new&maxPrice=100", 2, "other,easy")
	check("sort=new&ids=easy,main,other,medium", 4, "medium,other,main,easy")
	check("sort=popular&arranged=true", 1, "main")
	if _, err := f.db.ExecContext(t.Context(), `UPDATE scores SET published_at='2026-01-02 10:00+00' WHERE id='main'`); err != nil {
		t.Fatal(err)
	}
	check("sort=new", 2, "main,other")

	detail := func(id string) []contracts.Arrangement {
		return decode[contracts.Score](t, f.request(t, "GET", "scores/"+id, "", nil, 200)).Arrangements
	}
	if got := detail("easy"); !reflect.DeepEqual(got, versions) {
		t.Fatalf("arrangements of easy edition: %+v", got)
	}

	f.request(t, "POST", "scores/main/unlist", `{"reason":"Переработка"}`, moderator, 200)
	f.request(t, "GET", "scores/main", "", nil, 404)
	check("sort=asc", 2, "easy,other")
	check("sort=new", 2, "medium,other")
	check("ids=main", 0, "")
	if got := detail("medium"); !reflect.DeepEqual(got, versions[:2]) {
		t.Fatalf("removed original still visible: %+v", got)
	}
	f.request(t, "POST", "scores/easy/unlist", `{"reason":"Переработка"}`, moderator, 200)
	check("sort=asc", 2, "other,medium")
	check("arranged=true", 0, "")
	if got := detail("medium"); len(got) != 0 {
		t.Fatal("single edition should not offer a switcher", got)
	}
}

func arrangementRequest(t *testing.T, cookie *http.Cookie, parent, level string, changes map[string]string) *http.Request {
	t.Helper()
	fields := map[string]string{
		"arrangementOf": parent, "level": level, "title": "Клавир", "composer": "Композитор",
		"arranger": "Редакция", "cover": "1", "price": "25000", "rights": "true",
	}
	maps.Copy(fields, changes)
	var body bytes.Buffer
	form := multipart.NewWriter(&body)
	for key, value := range fields {
		if err := form.WriteField(key, value); err != nil {
			t.Fatal(err)
		}
	}
	if err := form.Close(); err != nil {
		t.Fatal(err)
	}
	r := httptest.NewRequest("POST", "/api/scores", &body)
	r.Header.Set("Content-Type", form.FormDataContentType())
	r.AddCookie(cookie)
	return r
}

func (f *fixture) postArrangement(t *testing.T, cookie *http.Cookie, parent, level string, changes map[string]string, status int) contracts.Score {
	t.Helper()
	r := arrangementRequest(t, cookie, parent, level, changes)
	w := httptest.NewRecorder()
	f.mux.ServeHTTP(w, r)
	if w.Code != status {
		t.Fatalf("arrangement: got %d %s, expected %d", w.Code, w.Body.String(), status)
	}
	if status != 200 {
		return contracts.Score{}
	}
	return decode[contracts.Score](t, w)
}

func TestStudioArrangements(t *testing.T) {
	f := openFixture(t)
	owner, seller := f.as(t, "seller")
	_, other := f.asEmail(t, "seller", "other@example.org")
	_, moderator := f.as(t, "moderator")
	base := contracts.Score{ID: "main", WorkID: "opus", Title: "Клавир", Composer: "Композитор", Level: 3, Price: 40000, Cover: 1, Pages: 1, DurationMs: 20000, PreviewMs: 5000}
	if err := f.PublishDemo(t.Context(), owner.ID, base, base.ID); err != nil {
		t.Fatal(err)
	}
	f.postArrangement(t, other, base.WorkID, "2", nil, 404)
	f.postArrangement(t, seller, base.ID, "2", nil, 404)
	f.postArrangement(t, seller, base.WorkID, "3", nil, 400)
	for _, invalid := range []map[string]string{
		{"id": base.ID}, {"workId": base.WorkID}, {"title": "Другая пьеса"}, {"composer": "Другой автор"},
	} {
		f.postArrangement(t, seller, base.WorkID, "2", invalid, 400)
	}

	submit := func(parent string) contracts.Score {
		t.Helper()
		draft := f.postArrangement(t, seller, parent, "2", nil, 200)
		if draft.WorkID == parent || draft.WorkID == base.WorkID || draft.State != "draft" {
			t.Fatalf("expected a separate draft: %+v", draft)
		}
		f.postScore(t, seller, draft.ID, draft.WorkID, true, 200)
		job, err := f.Claim(t.Context())
		if err != nil || job == nil || job.id != draft.ID {
			t.Fatal(job, err)
		}
		if err = f.Complete(t.Context(), job, 2, 20000, 5000, nil, ""); err != nil {
			t.Fatal(err)
		}
		f.request(t, "POST", "scores/"+draft.ID+"/submit", "", seller, 200)
		return draft
	}
	first := submit(base.WorkID)
	second := submit(base.WorkID)
	readMain := func() contracts.Score {
		return decode[contracts.Score](t, f.request(t, "GET", "scores/main", "", nil, 200))
	}
	if got := readMain(); len(got.Arrangements) != 0 {
		t.Fatal("unapproved arrangements visible", got.Arrangements)
	}

	// A second moderator can approve a competing submission between
	// validation at submit time and publication. Only one can win.
	results := make(chan int, 2)
	for _, v := range []contracts.Score{first, second} {
		go func() {
			r := httptest.NewRequest("POST", "/api/scores/"+v.ID+"/approve", nil)
			r.AddCookie(moderator)
			w := httptest.NewRecorder()
			f.mux.ServeHTTP(w, r)
			results <- w.Code
		}()
	}
	statuses := []int{<-results, <-results}
	slices.Sort(statuses)
	if !slices.Equal(statuses, []int{200, 400}) {
		t.Fatalf("competing approvals returned %v", statuses)
	}
	got := readMain()
	if len(got.Arrangements) != 2 || got.Arrangements[0].Level != 2 || got.Arrangements[1].ID != base.ID {
		t.Fatalf("expected the original and one new arrangement: %+v", got.Arrangements)
	}
	winner := decode[contracts.Score](t, f.request(t, "GET", "scores/"+got.Arrangements[0].ID, "", nil, 200))
	f.postArrangement(t, seller, base.WorkID, "2", nil, 400)
	// Starting from an arrangement still checks the original's level.
	f.postArrangement(t, seller, winner.WorkID, "3", nil, 400)
	f.request(t, "POST", "scores/main/unlist", `{"reason":"Переработка"}`, moderator, 200)
	f.postArrangement(t, seller, base.WorkID, "1", nil, 404)
}

func TestArrangementSeedRespectsExistingCatalog(t *testing.T) {
	f := openFixture(t)
	owner, seller := f.as(t, "seller")
	_, moderator := f.as(t, "moderator")
	original := contracts.Score{ID: "main", Title: "Клавир", Composer: "Композитор", Level: 3, Cover: 1, Pages: 1, DurationMs: 20000, PreviewMs: 5000}
	if err := f.PublishDemo(t.Context(), owner.ID, original, original.ID); err != nil {
		t.Fatal(err)
	}
	seed := func(v contracts.Score) {
		t.Helper()
		if err := f.PublishDemoArrangement(t.Context(), owner.ID, v, v.ID, original.ID); err != nil {
			t.Fatal(err)
		}
	}
	existing := original
	existing.ID, existing.Level = "seller-edition", 2
	seed(existing)
	if got := f.request(t, "GET", "scores/seller-edition", "", nil, 200); strings.Contains(got.Body.String(), `"keyboard"`) {
		t.Fatal("an unknown keyboard range must be omitted", got.Body.String())
	}
	existing.Keyboard = &contracts.Keyboard{Low: 35, High: 85}
	seed(existing)
	seed(existing)
	backfilled := decode[contracts.Score](t, f.request(t, "GET", "scores/seller-edition", "", nil, 200))
	if backfilled.Keyboard == nil || *backfilled.Keyboard != *existing.Keyboard {
		t.Fatalf("repeated seed did not add keyboard metadata: %+v", backfilled)
	}
	// A later release adds two demo arrangements that no longer fit.
	duplicate := existing
	duplicate.ID = "occupied"
	seed(duplicate)
	f.request(t, "GET", "scores/occupied", "", seller, 404)
	renamed := original
	renamed.ID, renamed.Level, renamed.Title = "mismatch", 1, "Другой заголовок"
	seed(renamed)
	f.request(t, "GET", "scores/mismatch", "", seller, 404)

	f.request(t, "POST", "scores/seller-edition/unlist", `{"reason":"Переработка"}`, moderator, 200)
	seed(duplicate)
	f.request(t, "POST", "scores/main/unlist", `{"reason":"Переработка"}`, moderator, 200)
	existing.Genres = []string{"calm"}
	seed(existing)
	old := decode[contracts.Score](t, f.request(t, "GET", "scores/seller-edition", "", seller, 200))
	if old.State != "unlisted" || !slices.Equal(old.Genres, existing.Genres) {
		t.Fatalf("repeated seed changed a retired edition: %+v", old)
	}
	hidden := original
	hidden.ID, hidden.Level = "hidden", 1
	seed(hidden)
	f.request(t, "GET", "scores/hidden", "", seller, 404)
	// Only the reserved level freed by the seller can be added. Skipped
	// editions must leave no orphan works or new public versions.
	var works int
	if err := f.db.QueryRowContext(t.Context(), "SELECT count(*) FROM works").Scan(&works); err != nil || works != 3 {
		t.Fatalf("expected three works, got %d (%v)", works, err)
	}
	got := decode[contracts.Score](t, f.request(t, "GET", "scores/occupied", "", nil, 200))
	if len(got.Arrangements) != 0 {
		t.Fatalf("unexpected publications: %+v", got.Arrangements)
	}
}

func TestArrangementDuringUnlist(t *testing.T) {
	f := openFixture(t)
	owner, seller := f.as(t, "seller")
	v := contracts.Score{ID: "main", Title: "Клавир", Composer: "Композитор", Level: 3, Cover: 1, Pages: 1, DurationMs: 20000, PreviewMs: 5000}
	if err := f.PublishDemo(t.Context(), owner.ID, v, v.ID); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(t.Context(), 10*time.Second)
	defer cancel()
	tx, err := f.db.BeginTx(ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	// Hold the same work and score locks as an uncommitted unlist.
	var pid int
	if err := tx.QueryRowContext(ctx, "SELECT pg_backend_pid() FROM works WHERE id='main' FOR UPDATE").Scan(&pid); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.ExecContext(ctx, "UPDATE scores SET state='unlisted' WHERE id='main'"); err != nil {
		t.Fatal(err)
	}
	req := arrangementRequest(t, seller, v.ID, "1", nil).WithContext(ctx)
	result := make(chan int, 1)
	go func() {
		w := httptest.NewRecorder()
		f.mux.ServeHTTP(w, req)
		result <- w.Code
	}()
	for {
		var blocked bool
		if err := f.db.QueryRowContext(ctx, "SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid)))", pid).Scan(&blocked); err != nil {
			t.Fatal(err)
		}
		if blocked {
			break
		}
		select {
		case code := <-result:
			t.Fatalf("arrangement skipped the unlist lock: HTTP %d", code)
		case <-time.After(10 * time.Millisecond):
		}
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	if code := <-result; code != 404 {
		t.Fatalf("expected refusal after concurrent unlist, got HTTP %d", code)
	}
}
