package market

import (
	"net/http"
	"net/url"
	"testing"

	"piano/contracts"
)

func TestExcerptField(t *testing.T) {
	form := url.Values{
		"title": {"Study"}, "composer": {"Tutor"}, "level": {"1"},
		"price": {"100"}, "rights": {"true"},
	}
	for _, value := range []string{"true", "false"} {
		form.Set("excerpt", value)
		got, err := scoreFields(&http.Request{PostForm: form})
		if err != nil || got.Excerpt != (value == "true") {
			t.Errorf("excerpt=%s: got %t (%v)", value, got.Excerpt, err)
		}
	}
	for _, values := range [][]string{{""}, {"1"}, {"yes"}, {"True"}, {"true", "false"}, {"true", "true"}} {
		form["excerpt"] = values
		if _, err := scoreFields(&http.Request{PostForm: form}); err == nil {
			t.Errorf("accepted excerpt=%q", values)
		}
	}
}

func TestSellerExcerptEdits(t *testing.T) {
	f := openFixture(t)
	_, seller := f.as(t, "seller")
	v := f.postArrangement(t, seller, "", "2", map[string]string{"arranger": "Мария Соколова", "excerpt": "true"}, 200)
	if !v.Excerpt {
		t.Fatal("new teaching excerpt not marked")
	}
	// Older clients omit the field both on ordinary edits and on re-upload.
	for _, files := range []bool{false, true} {
		got := f.postScore(t, seller, v.ID, v.WorkID, files, 200)
		if !got.Excerpt {
			t.Fatalf("omitted field cleared the excerpt mark, files=%t", files)
		}
	}
	job, err := f.Claim(t.Context())
	if err != nil || job == nil || job.id != v.ID {
		t.Fatal(job, err)
	}
	if err := f.Complete(t.Context(), job, 2, 20000, 5000, nil, ""); err != nil {
		t.Fatal(err)
	}
	got := f.postArrangement(t, seller, "", "2", map[string]string{
		"id": v.ID, "arranger": "Учебный фрагмент · Название студии", "excerpt": "false",
	}, 200)
	if got.Excerpt || got.State != "ready" || got.Pages != 2 {
		t.Fatalf("explicit clear failed or changed files: %+v", got)
	}
}

func TestExcerptMigrationAndReseed(t *testing.T) {
	f := openFixture(t)
	ctx := t.Context()
	owner, seller := f.as(t, "seller")
	v := contracts.Score{
		ID: DemoScoreID(13), Title: "Клавир", Composer: "Композитор", Level: 2,
		Cover: 1, Pages: 1, DurationMs: 20000, PreviewMs: 5000,
	}
	if err := f.PublishDemo(ctx, owner.ID, v, "demo/"+v.ID); err != nil {
		t.Fatal(err)
	}
	root := v.ID
	v.ID, v.Level = DemoScoreID(101), 1
	seed := func() {
		t.Helper()
		if err := f.PublishDemoArrangement(ctx, owner.ID, v, "demo/"+v.ID, root); err != nil {
			t.Fatal(err)
		}
	}
	seed()
	revision := f.postScore(t, seller, "", v.ID, false, 200)
	if _, err := f.db.ExecContext(ctx, "ALTER TABLE scores DROP COLUMN excerpt"); err != nil {
		t.Fatal(err)
	}
	v.Excerpt = true
	for range 2 {
		if err := f.Migrate(ctx); err != nil {
			t.Fatal(err)
		}
		seed()
		for id, want := range map[string]bool{v.ID: true, root: false, revision.ID: false} {
			got, err := f.getScore(ctx, owner, id)
			if err != nil || got.Excerpt != want {
				t.Fatalf("edition %s: got excerpt %t, want %t (%v)", id, got.Excerpt, want, err)
			}
		}
	}
}
