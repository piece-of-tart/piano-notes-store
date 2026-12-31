//go:build integration

package bootstrap

import (
	"context"
	"database/sql"
	"errors"
	"os"
	"testing"

	_ "github.com/jackc/pgx/v5/stdlib"

	"piano/contracts"
	"piano/internal/media"
)

type pilotStore struct {
	t       *testing.T
	missing string
}

func (s *pilotStore) Get(_ context.Context, key string) ([]byte, error) {
	switch key {
	case "demo/old/score.pdf", "demo/old/score.mid":
		return []byte(key), nil
	default:
		s.t.Errorf("unexpected download of %s", key)
		return nil, os.ErrNotExist
	}
}

func (s *pilotStore) CheckObject(_ context.Context, key string) error {
	if key == s.missing {
		return os.ErrNotExist
	}
	return nil
}

func (s *pilotStore) Put(_ context.Context, key string, _ []byte) error {
	s.t.Errorf("attempted to replace %s", key)
	return os.ErrPermission
}

func TestReseedPreservesWithdrawnEditionAfterStorageFailure(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Fatal("missing sandbox configuration: run make integration")
	}
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	ctx := t.Context()
	// All rows are scoped to this connection. The buyer keeps access to the
	// withdrawn edition even after a newer edition replaces it in the catalog.
	if _, err := db.ExecContext(ctx, `
		SET search_path = pg_temp;
		CREATE TEMP TABLE works (id text, seller_id text);
		CREATE TEMP TABLE scores (id text, work_id text, prefix text, state text, cover int);
		CREATE TEMP TABLE purchases (score_id text, buyer_id text);
		INSERT INTO works VALUES ('old','seller');
		INSERT INTO scores VALUES ('old','old','demo/old','unlisted',36),
			('new','old','uploads/new','published',1);
		INSERT INTO purchases VALUES ('old','buyer');`); err != nil {
		t.Fatal(err)
	}
	store := &pilotStore{t: t, missing: "demo/old/full.json"}
	a := importer{db: db, store: store}
	seed := func() error {
		return a.seedScore(ctx, "seller", contracts.Score{ID: "old", Cover: 1}, media.Demo{
			Number: 1, PDF: []byte("demo/old/score.pdf"), MIDI: []byte("demo/old/score.mid"),
		}, true)
	}
	if err := seed(); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("missing recording: %v", err)
	}
	store.missing = ""
	if err := seed(); err != nil {
		t.Fatal(err)
	}
	var preserved bool
	err = db.QueryRowContext(ctx, `
		SELECT EXISTS(SELECT FROM purchases p JOIN scores s ON s.id=p.score_id
			WHERE p.buyer_id='buyer' AND s.id='old' AND s.prefix='demo/old'
			AND s.cover=36 AND s.state='unlisted')
		AND EXISTS(SELECT FROM scores WHERE id='new' AND state='published')`).Scan(&preserved)
	if err != nil || !preserved {
		t.Fatalf("purchase or edition changed on retry: %v", err)
	}
}
