package migrations

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
)

// Limit grants to Pianoforma objects. In particular the runtime cannot edit
// the migration history, drop tables, or modify unrelated data in the schema.
// Every interpolated identifier is quoted by PostgreSQL, never by the caller.
func grant(ctx context.Context, tx *sql.Tx, role string, complete bool) error {
	var namespace, recipient string
	var canCreate bool
	err := tx.QueryRowContext(ctx, `
		SELECT quote_ident(current_schema()),quote_ident(rolname),
			rolsuper OR has_schema_privilege(oid,current_schema(),'CREATE')
		FROM pg_roles WHERE rolname::text=$1 AND lower(rolname)<>'public'`, role).Scan(&namespace, &recipient, &canCreate)
	if errors.Is(err, sql.ErrNoRows) {
		return fmt.Errorf("unknown runtime role %q", role)
	}
	if err != nil {
		return err
	}
	if canCreate {
		return fmt.Errorf("%q must be a separate role without CREATE on the application schema", role)
	}
	grants := []string{
		"GRANT USAGE ON SCHEMA " + namespace,
		"GRANT SELECT ON schema_migrations",
		"GRANT SELECT, INSERT ON score_history, order_keys, payment_events, purchases, editorial_revisions, media_variants",
		"GRANT SELECT, INSERT, UPDATE ON users, works, scores, market_settings, orders, corrections, editorial_entries, edition_sources, edition_guides",
		"GRANT SELECT, INSERT, DELETE ON sessions, favorites, piece_requests",
		"GRANT SELECT, INSERT, UPDATE, DELETE ON reviews, media_assets, media_cleanup",
		"GRANT USAGE ON SEQUENCE favorites_saved_order_seq, piece_requests_requested_order_seq, score_history_id_seq, media_assets_id_seq",
	}
	if complete {
		// During a pilot upgrade the importer can run at version 3 before
		// the cleanup and audit tables exist.
		grants = append(grants,
			"GRANT SELECT, INSERT, UPDATE, DELETE ON upload_cleanup",
			"GRANT SELECT, INSERT ON admin_events",
			"GRANT USAGE ON SEQUENCE admin_events_id_seq",
		)
	}
	for _, statement := range grants {
		if _, err := tx.ExecContext(ctx, statement+" TO "+recipient); err != nil {
			return err
		}
	}
	return nil
}
