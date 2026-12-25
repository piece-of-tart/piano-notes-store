//go:build integration

package assets

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"

	"piano/internal/migrations"
)

type fakeStore struct {
	files    map[string][]byte
	failOn   string
	afterPut func()
}

func (s *fakeStore) Put(_ context.Context, key string, b []byte) error {
	if s.failOn != "" && strings.HasSuffix(key, s.failOn) {
		return errors.New("injected PUT failure")
	}
	s.files[key] = b
	if s.afterPut != nil {
		s.afterPut()
	}
	return nil
}

func (s *fakeStore) Get(_ context.Context, key string) ([]byte, error) {
	b, ok := s.files[key]
	if !ok {
		return nil, os.ErrNotExist
	}
	return b, nil
}

func (s *fakeStore) Delete(_ context.Context, key string) error {
	delete(s.files, key)
	return nil
}

func libraryFixture(t *testing.T) (*Service, *fakeStore) {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Fatal("missing sandbox configuration: run make integration")
	}
	cfg, err := pgx.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	var suffix [16]byte
	rand.Read(suffix[:])
	namespace := "assets_test_" + hex.EncodeToString(suffix[:])
	cfg.RuntimeParams["search_path"] = namespace
	db := stdlib.OpenDB(*cfg)
	t.Cleanup(func() { db.Close() })
	ctx := t.Context()
	if _, err := db.ExecContext(ctx, "CREATE SCHEMA "+namespace); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if _, err := db.Exec("DROP SCHEMA " + namespace + " CASCADE"); err != nil {
			t.Error(err)
		}
	})
	store := &fakeStore{files: make(map[string][]byte)}
	s := New(db, store)
	for range 2 {
		if err := migrations.Apply(ctx, db); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := db.ExecContext(ctx, `
        INSERT INTO users(id,email,name,password_hash,role)
        VALUES ('moderator','moderator@example.org','Editor','test','moderator')`); err != nil {
		t.Fatal(err)
	}
	return s, store
}

func processOne(t *testing.T, s *Service) {
	t.Helper()
	if ok, err := s.ProcessNext(t.Context()); err != nil || !ok {
		t.Fatalf("expected work, got %t: %v", ok, err)
	}
}

func TestSeedDetectsCorruptionWithoutReplacingObjects(t *testing.T) {
	s, store := libraryFixture(t)
	ctx := t.Context()
	seed := func() error { return s.Seed(ctx, 1, "cover", "cover", samplePNG(t, 32, 24)) }
	if err := seed(); err != nil {
		t.Fatal(err)
	}
	for key, saved := range store.files {
		store.files[key] = []byte("damaged")
		if err := seed(); err == nil || !strings.Contains(err.Error(), "checksum mismatch") || string(store.files[key]) != "damaged" {
			t.Fatalf("seed on corrupted %s: %v", key, err)
		}
		store.files[key] = saved
	}
	var key string
	if err := s.db.QueryRowContext(ctx, "SELECT original_key FROM media_assets WHERE id=1").Scan(&key); err != nil {
		t.Fatal(err)
	}
	delete(store.files, key)
	if err := seed(); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("missing original: %v", err)
	}
	if _, err := s.db.ExecContext(ctx, "DELETE FROM media_variants WHERE asset_id=1 AND name='small'"); err != nil {
		t.Fatal(err)
	}
	if err := seed(); err == nil || !strings.Contains(err.Error(), "incomplete set") {
		t.Fatalf("missing variant: %v", err)
	}
}

func TestAssetSeedAndUsage(t *testing.T) {
	s, store := libraryFixture(t)
	ctx := t.Context()
	png := samplePNG(t, 32, 24)
	if err := s.Seed(ctx, 1, "base", "cover", png); err != nil {
		t.Fatal(err)
	}
	if _, err := s.change(ctx, "moderator", 1, "delete", metadata{}); err != errBuiltIn {
		t.Fatal("built-in cover deletion", err)
	}
	if err := s.Seed(ctx, 70, "portrait", "portrait", png); err != nil {
		t.Fatal(err)
	}
	if _, err := s.change(ctx, "moderator", 70, "edit", metadata{Name: "edited"}); err != nil {
		t.Fatal(err)
	}
	if err := s.Seed(ctx, 70, "portrait", "portrait", nil); err != nil {
		t.Fatal(err)
	}
	if _, err := s.db.ExecContext(ctx, `
		INSERT INTO editorial_entries(kind,slug,title,archived,asset_id,position,body)
		    VALUES ('composer','name','Archived',true,70,1,'{}');
		INSERT INTO users(id,email,name,password_hash,role) VALUES ('seller','x@y.z','user','test','seller');
		INSERT INTO works(id,seller_id) VALUES ('work','seller');
		INSERT INTO scores(id,work_id,title,composer,arranger,level,price,cover,state)
		    VALUES ('demo','work','Piece','Composer','',1,0,1,'draft')`); err != nil {
		t.Fatal(err)
	}
	if _, err := s.change(ctx, "moderator", 70, "delete", metadata{}); err != errInUse {
		t.Fatalf("archived reference not protected: %v", err)
	}
	page, err := s.list(ctx, filter{query: "EditeD", limit: 1})
	if err != nil || page.Total != 1 || len(page.Items) != 1 || page.Items[0].Name != "edited" || len(page.Items[0].Uses) != 1 ||
		page.Items[0].Uses[0].URL != "/admin?tab=composer&slug=name" || len(store.files) != 10 {
		t.Fatalf("seed or usage mismatch: %+v %v", page, err)
	}
	covers, err := s.covers(ctx)
	if err != nil || len(covers) != 1 || covers[0].ID != 1 || len(covers[0].Uses) != 0 {
		t.Fatalf("seller metadata leak: %+v %v", covers, err)
	}
}

func TestAssetLeaseRetryAndCollection(t *testing.T) {
	s, store := libraryFixture(t)
	ctx := t.Context()
	id, err := s.create(ctx, "moderator", 0, "cover", metadata{Name: "new"}, samplePNG(t, 64, 32))
	if err != nil || id != 1000 {
		t.Fatalf("new id %d: %v", id, err)
	}
	j, err := s.claim(ctx)
	if err != nil || j.id != id {
		t.Fatal(j, err)
	}
	if _, err := s.claim(ctx); !errors.Is(err, sql.ErrNoRows) {
		t.Fatalf("duplicate lease: %v", err)
	}
	if _, err := s.change(ctx, "moderator", id, "delete", metadata{}); err != errConflict {
		t.Fatal("processing asset deleted", err)
	}
	if _, err := s.db.ExecContext(ctx, "UPDATE media_assets SET lease_until=now()-interval '1 minute'"); err != nil {
		t.Fatal(err)
	}
	store.failOn = "medium.webp"
	processOne(t, s)
	got, err := s.get(ctx, id)
	if err != nil || got.Status != "failed" || got.Error == "" || len(got.Variants) != 0 {
		t.Fatalf("partial publication: %+v %v", got, err)
	}
	store.failOn = ""
	if _, err := s.change(ctx, "moderator", id, "retry", metadata{}); err != nil {
		t.Fatal(err)
	}
	processOne(t, s)
	got, err = s.get(ctx, id)
	if err != nil || got.Status != "ready" || len(got.Variants) != 4 || got.Error != "" {
		t.Fatalf("retry failed: %+v %v", got, err)
	}
	if _, err := s.db.ExecContext(ctx, "UPDATE media_cleanup SET remove_after=now()"); err != nil {
		t.Fatal(err)
	}
	for range 4 {
		processOne(t, s)
	}
	if len(store.files) != 5 {
		t.Fatalf("orphan collection left %d objects, want 5", len(store.files))
	}
	if _, err := s.change(ctx, "moderator", id, "delete", metadata{}); err != nil {
		t.Fatal(err)
	}
	if ok, err := s.ProcessNext(ctx); ok || err != nil {
		t.Fatalf("collected unexpired trash: %t %v", ok, err)
	}
	if _, err := s.db.ExecContext(ctx, "UPDATE media_assets SET deleted_at=now()-interval '31 days'"); err != nil {
		t.Fatal(err)
	}
	processOne(t, s)
	if _, err := s.change(ctx, "moderator", id, "restore", metadata{}); !errors.Is(err, sql.ErrNoRows) {
		t.Fatal("resurrected deleted metadata", err)
	}
	for range 5 {
		processOne(t, s)
	}
	if len(store.files) != 0 {
		t.Fatal("objects survived garbage collection")
	}
}
