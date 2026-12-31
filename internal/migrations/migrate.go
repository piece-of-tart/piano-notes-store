// Package migrations applies the ordered, immutable PostgreSQL migration set.
// Changing published files is forbidden. Corrections go in a new migration.
package migrations

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"regexp"
	"strconv"

	"piano/internal/migrations/schema"
)

//go:embed sql/*.sql
var scripts embed.FS

var ErrSeedRequired = errors.New("old catalog covers need import: run seed, then migrate -strict")

const history = `CREATE TABLE IF NOT EXISTS schema_migrations (
	version integer PRIMARY KEY CHECK (version > 0),
	name text NOT NULL UNIQUE,
	checksum text NOT NULL CHECK (length(checksum) = 64),
	applied_at timestamptz NOT NULL DEFAULT clock_timestamp(),
	min_runtime integer NOT NULL DEFAULT 1 CHECK (min_runtime BETWEEN 1 AND version)
)`

type migration struct {
	version              int
	name, checksum, body string
}

var filename = regexp.MustCompile(`^([0-9]{3})_[a-z][a-z0-9_]*\.sql$`)

func load(files fs.FS) ([]migration, error) {
	entries, err := fs.ReadDir(files, "sql")
	if err != nil {
		return nil, err
	}
	all := make([]migration, 0, len(entries))
	for i, entry := range entries {
		name := entry.Name()
		m := filename.FindStringSubmatch(name)
		if m == nil {
			return nil, fmt.Errorf("invalid migration filename %q", name)
		}
		version, _ := strconv.Atoi(m[1])
		if version != i+1 {
			return nil, fmt.Errorf("expected migration %03d, found %s", i+1, name)
		}
		body, err := fs.ReadFile(files, "sql/"+name)
		if err != nil {
			return nil, err
		}
		all = append(all, migration{version: version, name: name, checksum: fmt.Sprintf("%x", sha256.Sum256(body)), body: string(body)})
	}
	if len(all) != schema.Current {
		return nil, fmt.Errorf("binary expects %d migrations, embedded %d", schema.Current, len(all))
	}
	return all, nil
}

func applied(ctx context.Context, tx *sql.Tx, all []migration) (int, error) {
	rows, err := tx.QueryContext(ctx, "SELECT version,name,checksum FROM schema_migrations ORDER BY version")
	if err != nil {
		return 0, err
	}
	defer rows.Close()
	n := 0
	for rows.Next() {
		var m migration
		if err := rows.Scan(&m.version, &m.name, &m.checksum); err != nil {
			return 0, err
		}
		if n >= len(all) || m.version != all[n].version || m.name != all[n].name {
			return 0, fmt.Errorf("unexpected migration %d (%s): history is incomplete or newer than this binary", m.version, m.name)
		}
		if m.checksum != all[n].checksum {
			return 0, fmt.Errorf("migration checksum mismatch for %s", m.name)
		}
		n++
	}
	return n, rows.Err()
}

func Apply(ctx context.Context, db *sql.DB) error {
	return ApplyWithRole(ctx, db, "")
}

// ApplyWithRole commits one coherent batch under the original pilot lock.
// ErrSeedRequired is the sole non-nil result that indicates a committed batch.
// The importer never needs DDL privileges and never runs under this lock.
func ApplyWithRole(ctx context.Context, db *sql.DB, runtimeRole string) error {
	all, err := load(scripts)
	if err != nil {
		return err
	}
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(73510432)"); err != nil {
		return err
	}
	// Constrain all unqualified names to the selected application schema,
	// including on a fresh install next to another schema with the same tables.
	if _, err := tx.ExecContext(ctx, "SELECT set_config('search_path',quote_ident(current_schema()),true)"); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, history); err != nil {
		return err
	}
	n, err := applied(ctx, tx, all)
	if err != nil {
		return err
	}
	var waiting bool
	for _, m := range all[n:] {
		if m.version == 4 {
			err := tx.QueryRowContext(ctx, `
				SELECT EXISTS(SELECT FROM scores s LEFT JOIN media_assets a ON a.id=s.cover WHERE a.id IS NULL)`).Scan(&waiting)
			if err != nil {
				return err
			}
			if waiting {
				break
			}
		}
		if _, err := tx.ExecContext(ctx, m.body); err != nil {
			return fmt.Errorf("apply %s: %w", m.name, err)
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO schema_migrations(version,name,checksum) VALUES($1,$2,$3)`, m.version, m.name, m.checksum); err != nil {
			return err
		}
	}
	if runtimeRole != "" {
		if err := grant(ctx, tx, runtimeRole, !waiting); err != nil {
			return fmt.Errorf("grant runtime role: %w", err)
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	if waiting {
		return ErrSeedRequired
	}
	return nil
}
