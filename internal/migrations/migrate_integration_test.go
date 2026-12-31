//go:build integration

package migrations

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/stdlib"

	"piano/internal/migrations/schema"
)

func suffix() string {
	var b [12]byte
	rand.Read(b[:])
	return hex.EncodeToString(b[:])
}

func sandbox(t *testing.T) *sql.DB {
	t.Helper()
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Fatal("missing sandbox configuration: run make integration")
	}
	cfg, err := pgx.ParseConfig(dsn)
	if err != nil {
		t.Fatal(err)
	}
	name := "migrations_test_" + suffix()
	cfg.RuntimeParams["search_path"] = name
	db := stdlib.OpenDB(*cfg)
	t.Cleanup(func() { db.Close() })
	exec(t, db, "CREATE SCHEMA "+name)
	t.Cleanup(func() {
		if _, err := db.Exec("DROP SCHEMA " + name + " CASCADE"); err != nil {
			t.Error(err)
		}
	})
	return db
}

func exec(t *testing.T, db *sql.DB, query string) {
	t.Helper()
	if _, err := db.ExecContext(t.Context(), query); err != nil {
		t.Fatalf("%s: %v", query, err)
	}
}

func check(t *testing.T, db *sql.DB, query string) {
	t.Helper()
	var ok bool
	if err := db.QueryRowContext(t.Context(), query).Scan(&ok); err != nil || !ok {
		t.Fatalf("expected true: %s (%v)", query, err)
	}
}

func TestConcurrentBootstrap(t *testing.T) {
	db := sandbox(t)
	ctx := t.Context()
	if schema.Check(ctx, db) == nil || schema.CheckSeed(ctx, db) == nil {
		t.Fatal("uninitialized database accepted")
	}
	check(t, db, "SELECT to_regclass('schema_migrations') IS NULL")
	const workers = 6
	results := make(chan error, workers)
	for range workers {
		go func() { results <- Apply(ctx, db) }()
	}
	for range workers {
		if err := <-results; err != nil {
			t.Error(err)
		}
	}
	if err := schema.Check(ctx, db); err != nil {
		t.Fatal(err)
	}
	check(t, db, `SELECT convalidated FROM pg_constraint WHERE conrelid='scores'::regclass AND conname='scores_cover_asset'`)
	check(t, db, "SELECT NOT EXISTS(SELECT FROM users) AND NOT EXISTS(SELECT FROM media_assets)")
	exec(t, db, "UPDATE market_settings SET sales_paused=true")
	if err := Apply(ctx, db); err != nil {
		t.Fatal(err)
	}
	check(t, db, "SELECT sales_paused FROM market_settings")
}

func TestPilotUpgradePreservesPurchase(t *testing.T) {
	db := sandbox(t)
	ctx := t.Context()
	// Reproduce the final unversioned schema: numbered covers in the
	// scores table, no library, and a previous buyer of a withdrawn score.
	baseline, err := scripts.ReadFile("sql/001_market.sql")
	if err != nil {
		t.Fatal(err)
	}
	exec(t, db, string(baseline))
	exec(t, db, `
		ALTER TABLE scores ADD CONSTRAINT scores_cover_1_36 CHECK (cover BETWEEN 1 AND 36);
		INSERT INTO users(id,email,name,password_hash,role) VALUES
			('s','seller@example.com','seller','test','seller'), ('b','buyer@example.com','buyer','test','buyer');
		INSERT INTO works(id,seller_id) VALUES ('w','s');
		INSERT INTO scores(id,work_id,title,composer,arranger,level,price,cover,state,prefix,pages,duration_ms,preview_ms)
			VALUES ('v','w','Old title','A','',1,99,36,'unlisted','private/v',1,20000,5000);
		INSERT INTO orders(id,buyer_id,seller_id,score_id,amount,currency,status)
			VALUES ('o','b','s','v',99,'RUB','paid');
		INSERT INTO purchases(buyer_id,score_id,order_id) VALUES ('b','v','o')`)
	for range 2 {
		if err := Apply(ctx, db); !errors.Is(err, ErrSeedRequired) {
			t.Fatalf("missing import checkpoint: %v", err)
		}
		if err := schema.CheckSeed(ctx, db); err != nil {
			t.Fatal(err)
		}
		if schema.Check(ctx, db) == nil {
			t.Fatal("runtime accepted an incomplete migration")
		}
		check(t, db, `SELECT NOT convalidated FROM pg_constraint WHERE conrelid='scores'::regclass AND conname='scores_cover_asset'`)
	}
	if _, err := db.ExecContext(ctx, "UPDATE scores SET cover=99 WHERE id='v'"); err == nil {
		t.Fatal("new orphan cover admitted during import")
	}
	exec(t, db, `
		INSERT INTO media_assets(id,name,kind,original_key,checksum,size,width,height,status)
			VALUES (36,'Illustration','cover','assets/source','test',1,1,1,'ready');
		INSERT INTO editorial_entries(kind,slug,title,asset_id,position,body)
			VALUES ('article','old','Editor title',36,1,'{}')`)
	for range 2 {
		if err := Apply(ctx, db); err != nil {
			t.Fatal(err)
		}
		if err := schema.Check(ctx, db); err != nil {
			t.Fatal(err)
		}
	}
	check(t, db, `SELECT convalidated FROM pg_constraint WHERE conrelid='scores'::regclass AND conname='scores_cover_asset'`)
	check(t, db, `SELECT EXISTS(SELECT FROM purchases p JOIN scores s ON p.score_id=s.id JOIN orders o ON p.order_id=o.id
		WHERE p.buyer_id='b' AND s.id='v' AND s.cover=36 AND s.prefix='private/v' AND s.state='unlisted'
			AND o.amount=99 AND o.status='paid')`)
	check(t, db, "SELECT title='Editor title' FROM editorial_entries WHERE slug='old'")
}

func TestHistoryAndApplicationRollback(t *testing.T) {
	db := sandbox(t)
	ctx := t.Context()
	if err := Apply(ctx, db); err != nil {
		t.Fatal(err)
	}
	future := schema.Current + 1
	exec(t, db, fmt.Sprintf("INSERT INTO schema_migrations(version,name,checksum) VALUES(%d,'future_additive.sql',repeat('a',64))", future))
	if err := schema.Check(ctx, db); err != nil {
		t.Fatalf("compatible expansion prevented rollback: %v", err)
	}
	if err := Apply(ctx, db); err == nil {
		t.Fatal("old migrator accepted unknown future DDL")
	}
	exec(t, db, fmt.Sprintf("UPDATE schema_migrations SET min_runtime=version WHERE version=%d", future))
	if schema.Check(ctx, db) == nil || schema.CheckSeed(ctx, db) == nil {
		t.Fatal("obsolete binary ignored incompatibility")
	}
	exec(t, db, fmt.Sprintf("DELETE FROM schema_migrations WHERE version=%d; UPDATE schema_migrations SET checksum=repeat('0',64) WHERE version=2", future))
	if err := Apply(ctx, db); err == nil || !strings.Contains(err.Error(), "checksum") {
		t.Fatalf("tampered checksum accepted: %v", err)
	}
	exec(t, db, "DELETE FROM schema_migrations WHERE version=2")
	if err := Apply(ctx, db); err == nil {
		t.Fatal("gap in history ignored")
	}
	if schema.Check(ctx, db) == nil {
		t.Fatal("partial history accepted")
	}
}

func TestRoleAndAtomicFailure(t *testing.T) {
	db := sandbox(t)
	ctx := t.Context()
	role := "app-" + suffix()
	if err := ApplyWithRole(ctx, db, role); err == nil {
		t.Fatal("unknown role accepted")
	}
	check(t, db, "SELECT to_regclass('schema_migrations') IS NULL AND to_regclass('scores') IS NULL")
	// The role is created only in the disposable integration cluster.
	quoted := pgx.Identifier{role}.Sanitize()
	exec(t, db, "CREATE ROLE "+quoted+" NOLOGIN")
	t.Cleanup(func() {
		if _, err := db.Exec("DROP OWNED BY " + quoted + "; DROP ROLE " + quoted); err != nil {
			t.Error(err)
		}
	})
	exec(t, db, "CREATE TABLE unrelated(id int)")
	for range 2 {
		if err := ApplyWithRole(ctx, db, role); err != nil {
			t.Fatal(err)
		}
	}
	db.SetMaxOpenConns(1)
	exec(t, db, "SET ROLE "+quoted)
	defer func() {
		if _, err := db.Exec("RESET ROLE"); err != nil {
			t.Error(err)
		}
	}()
	if err := schema.Check(ctx, db); err != nil {
		t.Fatal(err)
	}
	exec(t, db, "INSERT INTO media_assets(name,kind,original_key,checksum,size,width,height) VALUES ('first','cover','test','test',1,1,1)")
	check(t, db, "SELECT id=1000 FROM media_assets")
	exec(t, db, "INSERT INTO upload_cleanup(prefix) VALUES ('uploads/'||repeat('a',48))")
	exec(t, db, "UPDATE upload_cleanup SET lease=gen_random_uuid()")
	check(t, db, "SELECT lease IS NOT NULL FROM upload_cleanup")
	exec(t, db, "DELETE FROM upload_cleanup")
	for _, query := range []string{"CREATE TABLE other(id int)", "UPDATE schema_migrations SET checksum=repeat('a',64)", "SELECT * FROM unrelated", "DROP TABLE scores"} {
		if _, err := db.ExecContext(ctx, query); err == nil {
			t.Errorf("runtime role unexpectedly allowed %s", query)
		}
	}
}
