// Package schema provides the read-only compatibility check for application
// binaries. The SQL migration files belong only to the migrate executable.
package schema

import (
	"context"
	"database/sql"
	"fmt"
)

const (
	Current = 5
	// Only the importer can open the unvalidated pilot database. It supplies
	// the cover IDs needed by the next migration.
	ImportVersion = 3
)

func Check(ctx context.Context, db *sql.DB) error {
	return check(ctx, db, Current)
}

func CheckSeed(ctx context.Context, db *sql.DB) error {
	return check(ctx, db, ImportVersion)
}

func check(ctx context.Context, db *sql.DB, required int) error {
	// Compatible expansions allow a rollback to the previous application.
	// A later contract migration can explicitly retire obsolete binaries.
	var applied, minimum int
	err := db.QueryRowContext(ctx, `
		SELECT count(*) FILTER (WHERE version <= $1), COALESCE(max(min_runtime),1)
		FROM schema_migrations`, required).Scan(&applied, &minimum)
	if err != nil {
		return fmt.Errorf("read schema history (run migrate first): %w", err)
	}
	if applied != required {
		return fmt.Errorf("schema requires migrations 1..%d, found %d (run migrate)", required, applied)
	}
	if Current < minimum {
		return fmt.Errorf("schema requires runtime version %d or newer, binary supports %d", minimum, Current)
	}
	return nil
}
