//go:build integration

package market

import (
	"context"
	"database/sql"
	"errors"
	"strings"
	"sync"
	"testing"
)

type recordingUploads struct {
	testFiles
	db             *sql.DB
	failMIDI       bool
	failDelete     bool
	connectionHeld bool
	mu             sync.Mutex
	removed        []string
}

func (s *recordingUploads) Put(ctx context.Context, key string, data []byte) error {
	if s.db.Stats().InUse != 0 {
		s.connectionHeld = true
	}
	if s.failMIDI && strings.HasSuffix(key, "/score.mid") {
		return errors.New("MIDI write failed")
	}
	return s.testFiles.Put(ctx, key, data)
}

func (s *recordingUploads) DeleteUpload(_ context.Context, prefix string) error {
	if s.failDelete {
		return errors.New("object store unavailable")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.removed = append(s.removed, prefix)
	return nil
}

func TestUploadSurvivesInterruptedStorageOperation(t *testing.T) {
	f := openFixture(t)
	ctx := t.Context()
	store := &recordingUploads{testFiles: f.store.(testFiles), db: f.db, failMIDI: true}
	f.store = store
	_, seller := f.as(t, "seller")
	f.postScore(t, seller, "", "", true, 500)
	if store.connectionHeld {
		t.Fatal("object upload held an SQL connection")
	}
	var prefix string
	if err := f.db.QueryRowContext(ctx, "SELECT prefix FROM upload_cleanup WHERE lease IS NULL").Scan(&prefix); err != nil {
		t.Fatal(err)
	}
	if _, err := store.Get(ctx, prefix+"/score.pdf"); err != nil {
		t.Fatalf("partial upload missing: %v", err)
	}
	if processed, err := f.CollectUpload(ctx); err != nil || processed {
		t.Fatalf("collector skipped grace period: %v, %v", processed, err)
	}

	expire := func() {
		t.Helper()
		if _, err := f.db.ExecContext(ctx, "UPDATE upload_cleanup SET remove_after=now()"); err != nil {
			t.Fatal(err)
		}
	}
	expire()
	store.failDelete = true
	if processed, err := f.CollectUpload(ctx); !processed || err == nil {
		t.Fatalf("failed deletion was not reported: %v, %v", processed, err)
	}
	// A publishing request delayed beyond the grace period must never be able
	// to claim a partially deleted pair, even while the next retry is pending.
	if err := transaction(ctx, f.db, func(tx *sql.Tx) error {
		return attachUpload(ctx, tx, prefix, "")
	}); !errors.Is(err, conflict) {
		t.Fatalf("claimed upload must stay retired: %v", err)
	}
	store.failDelete = false
	if processed, err := f.CollectUpload(ctx); err != nil || processed {
		t.Fatalf("missing retry backoff: %v, %v", processed, err)
	}
	expire()
	if processed, err := f.CollectUpload(ctx); err != nil || !processed {
		t.Fatalf("retry failed: %v, %v", processed, err)
	}
	if len(store.removed) != 1 || store.removed[0] != prefix {
		t.Fatalf("wrong deletion target: %v", store.removed)
	}
}

func TestUploadCleanupProtectsReferencedEditions(t *testing.T) {
	f := openFixture(t)
	ctx := t.Context()
	store := &recordingUploads{testFiles: f.store.(testFiles), db: f.db}
	f.store = store
	_, seller := f.as(t, "seller")
	v := f.postScore(t, seller, "", "", true, 200)
	job, err := f.Claim(ctx)
	if err != nil || job == nil {
		t.Fatalf("claim: %v", err)
	}
	if err := f.Complete(ctx, job, 1, 15000, 3000, nil, ""); err != nil {
		t.Fatal(err)
	}
	f.postScore(t, seller, v.ID, "", true, 200)
	// This request writes to storage but cannot replace an in-flight edition.
	f.postScore(t, seller, v.ID, "", true, 409)
	var current string
	if err := f.db.QueryRowContext(ctx, "SELECT prefix FROM scores WHERE id=$1", v.ID).Scan(&current); err != nil {
		t.Fatal(err)
	}
	// Even an accidentally enqueued live prefix must survive collection.
	if _, err := f.db.ExecContext(ctx, "INSERT INTO upload_cleanup(prefix) VALUES ($1)", current); err != nil {
		t.Fatal(err)
	}
	if _, err := f.db.ExecContext(ctx, "UPDATE upload_cleanup SET remove_after=now()"); err != nil {
		t.Fatal(err)
	}

	results := make(chan error, 4)
	for range cap(results) {
		go func() {
			_, err := f.CollectUpload(ctx)
			results <- err
		}()
	}
	for range cap(results) {
		if err := <-results; err != nil {
			t.Error(err)
		}
	}
	seen := map[string]bool{}
	for _, prefix := range store.removed {
		if seen[prefix] || prefix == current {
			t.Errorf("duplicate or live prefix: %q", prefix)
		}
		seen[prefix] = true
	}
	if len(seen) != 2 || !seen[job.Prefix] {
		t.Fatalf("expected replaced and rejected upload, got %v", store.removed)
	}
}
