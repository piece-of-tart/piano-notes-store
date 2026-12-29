package market

import (
	"strings"
	"testing"
)

func TestStorageRetries(t *testing.T) {
	f := openFixture(t)
	ctx := t.Context()
	owner, seller := f.as(t, "seller")
	v := f.postScore(t, seller, "", "", true, 200)

	// Upgrade the previous schema with an upload already queued.
	if _, err := f.db.ExecContext(ctx, "ALTER TABLE scores DROP COLUMN storage_failures"); err != nil {
		t.Fatal(err)
	}
	if err := f.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	claim := func(attempt int) *Job {
		t.Helper()
		job, err := f.Claim(ctx)
		if err != nil || job == nil || job.id != v.ID || job.Attempt != attempt {
			t.Fatalf("expected attempt %d, got %+v, %v", attempt, job, err)
		}
		return job
	}
	expire := func() {
		t.Helper()
		if _, err := f.db.ExecContext(ctx, "UPDATE scores SET lease_until=now()-interval '1 second' WHERE id=$1", v.ID); err != nil {
			t.Fatal(err)
		}
	}
	fail := func(job *Job) {
		t.Helper()
		if err := f.StorageFailure(ctx, job); err != nil {
			t.Fatal(err)
		}
	}

	first := claim(1)
	fail(first)
	fail(first)
	if err := f.Complete(ctx, first, 3, 20000, 5000, nil, ""); err != nil {
		t.Fatal(err)
	}
	if job, err := f.Claim(ctx); err != nil || job != nil {
		t.Fatalf("unexpected immediate retry: %+v, %v", job, err)
	}
	if err := f.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	expire()
	second := claim(2)
	// A replacement worker inherits the budget of the crashed process.
	expire()
	replacement := claim(2)
	fail(second)
	fail(replacement)
	expire()
	last := claim(3)
	fail(last)
	fail(last)
	if job, err := f.Claim(ctx); err != nil || job != nil {
		t.Fatalf("exhausted upload still queued: %+v, %v", job, err)
	}
	draft, err := f.getScore(ctx, owner, v.ID)
	if err != nil || draft.State != "draft" || draft.Pages != 0 || !strings.Contains(draft.Reason, "PDF и MIDI") || len(draft.History) != 1 {
		t.Fatalf("missing retry instructions: %+v, %v", draft, err)
	}
	f.request(t, "POST", "scores/"+v.ID+"/submit", "", seller, 409)

	// A fresh pair can recover after a transient fault, even with a late
	// failure arriving from the previous upload.
	f.postScore(t, seller, v.ID, "", true, 200)
	next := claim(1)
	fail(last)
	fail(next)
	expire()
	if err := f.Complete(ctx, claim(2), 3, 20000, 5000, nil, ""); err != nil {
		t.Fatal(err)
	}
	ready, err := f.getScore(ctx, owner, v.ID)
	if err != nil || ready.State != "ready" || ready.Reason != "" || ready.Pages != 3 {
		t.Fatalf("failed to recover: %+v, %v", ready, err)
	}
}
