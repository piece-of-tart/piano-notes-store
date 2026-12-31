package editorial

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5/pgconn"
)

func List(ctx context.Context, db *sql.DB, all bool) ([]Entry, error) {
	rows, err := db.QueryContext(ctx, `
 SELECT e.kind,e.slug,e.title,e.asset_id,e.position,e.revision,e.archived,e.body,a.kind
 FROM editorial_entries e JOIN media_assets a ON a.id=e.asset_id WHERE NOT e.archived OR $1 ORDER BY e.kind,e.position,e.slug`, all)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []Entry{}
	for rows.Next() {
		var e Entry
		if err := rows.Scan(&e.Kind, &e.Slug, &e.Title, &e.AssetID, &e.Position, &e.Revision, &e.Archived, &e.Body, &e.AssetKind); err != nil {
			return nil, err
		}
		items = append(items, e)
	}
	return items, rows.Err()
}

func ComposerEditions(ctx context.Context, tx *sql.Tx, key string) ([]string, error) {
	var body []byte
	err := tx.QueryRowContext(ctx, `SELECT body FROM editorial_entries
 WHERE kind='composer' AND slug=$1 AND NOT archived`, key).Scan(&body)
	if err != nil {
		return nil, err
	}
	var c composer
	if err = json.Unmarshal(body, &c); err != nil {
		return nil, err
	}
	ids := make([]string, len(c.Editions))
	for i, id := range c.Editions {
		ids[i] = string(id)
	}
	return ids, nil
}

// Lock the asset through commit so a simultaneous trash request cannot
// disconnect a new publication. Sellers can only use the cover collection.
func RequireImage(ctx context.Context, tx *sql.Tx, id int, cover bool) error {
	var found int
	err := tx.QueryRowContext(ctx, `SELECT id FROM media_assets WHERE id=$1 AND deleted_at IS NULL
 AND status='ready' AND (NOT $2 OR kind='cover') FOR SHARE`, id, cover).Scan(&found)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrAsset
	}
	return err
}

// Seed is insert-only. Even archived articles and custom artwork survive
// subsequent imports; an interrupted initial import can be run again.
func Seed(ctx context.Context, db *sql.DB, entries []Entry) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, e := range entries {
		if _, err := e.validate(); err != nil {
			return errors.Join(errors.New(e.Kind+"/"+e.Slug), err)
		}
		var inserted bool
		err = tx.QueryRowContext(ctx, `INSERT INTO editorial_entries(kind,slug,title,asset_id,position,body)
  VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(kind,slug) DO NOTHING RETURNING true`,
			e.Kind, e.Slug, e.Title, e.AssetID, e.Position, e.Body).Scan(&inserted)
		if errors.Is(err, sql.ErrNoRows) {
			continue
		}
		if err != nil {
			return err
		}
		if err := RequireImage(ctx, tx, e.AssetID, false); err != nil {
			return err
		}
		e.Revision = 1
		if err := record(ctx, tx, e, nil); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func record(ctx context.Context, tx *sql.Tx, e Entry, editor *string) error {
	document, err := json.Marshal(e)
	if err != nil {
		return err
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO editorial_revisions(kind,slug,revision,document,editor_id)
 VALUES($1,$2,$3,$4,$5)`, e.Kind, e.Slug, e.Revision, document, editor)
	return err
}

func Rollback(ctx context.Context, tx *sql.Tx, kind, key string, revision int, editor string) (Entry, error) {
	var raw []byte
	err := tx.QueryRowContext(ctx, `SELECT document FROM editorial_revisions
 WHERE kind=$1 AND slug=$2 AND revision=$3`, kind, key, revision-1).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return Entry{}, ErrConflict
	}
	if err != nil {
		return Entry{}, err
	}
	var previous Entry
	if err := json.Unmarshal(raw, &previous); err != nil {
		return Entry{}, err
	}
	previous.Revision = revision
	return Publish(ctx, tx, previous, editor)
}

func Publish(ctx context.Context, tx *sql.Tx, e Entry, editor string) (Entry, error) {
	e.AssetKind = "" // Read-only, derived from the image.
	ids, err := e.validate()
	if err != nil {
		return Entry{}, err
	}
	if err = RequireImage(ctx, tx, e.AssetID, false); err != nil {
		return Entry{}, err
	}
	if !e.Archived && len(ids) > 0 {
		var count int
		if err = tx.QueryRowContext(ctx, `SELECT count(*) FROM scores WHERE id=ANY($1::text[]) AND state='published'`, ids).Scan(&count); err != nil {
			return Entry{}, err
		}
		if count != len(ids) {
			return Entry{}, ErrEdition
		}
	}
	args := []any{e.Kind, e.Slug, e.Title, e.AssetID, e.Position, e.Body, e.Archived}
	if e.Revision == 0 {
		err = tx.QueryRowContext(ctx, `INSERT INTO editorial_entries(kind,slug,title,asset_id,position,body,archived)
   VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING revision`, args...).Scan(&e.Revision)
	} else {
		err = tx.QueryRowContext(ctx, `UPDATE editorial_entries SET title=$3,asset_id=$4,position=$5,
    body=$6,archived=$7,revision=revision+1 WHERE kind=$1 AND slug=$2 AND revision=$8 RETURNING revision`,
			append(args, e.Revision)...).Scan(&e.Revision)
	}
	var pg *pgconn.PgError
	if errors.Is(err, sql.ErrNoRows) || errors.As(err, &pg) && pg.Code == "23505" {
		return Entry{}, ErrConflict
	}
	if err != nil {
		return Entry{}, err
	}
	return e, record(ctx, tx, e, &editor)
}
