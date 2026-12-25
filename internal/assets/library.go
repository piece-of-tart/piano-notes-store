package assets

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/url"
	"strconv"
	"strings"
	"time"
)

type variant struct {
	Name   string `json:"name"`
	URL    string `json:"url"`
	Width  int    `json:"width"`
	Height int    `json:"height"`
	Size   int    `json:"size"`
}

type usage struct {
	Type string `json:"type"`
	ID   string `json:"id"`
	Name string `json:"name"`
	URL  string `json:"url"`
}

type asset struct {
	ID int `json:"id"`
	metadata
	Kind      string     `json:"kind"`
	Status    string     `json:"status"`
	Width     int        `json:"width"`
	Height    int        `json:"height"`
	Size      int        `json:"size"`
	CreatedAt time.Time  `json:"createdAt"`
	DeletedAt *time.Time `json:"deletedAt,omitempty"`
	Error     string     `json:"error,omitempty"`
	Variants  []variant  `json:"variants"`
	Uses      []usage    `json:"uses"`
}

type filter struct {
	kind, status, query string
	deleted             bool
	limit, offset       int
}

type page struct {
	Items []asset `json:"items"`
	Total int     `json:"total"`
}

// Include drafts, withdrawn scores and archived entries. The seller's picker
// must never disclose these other users' titles, even for a shared cover.
const usesSQL = `
	SELECT 'score' AS type,s.id,s.title AS name FROM scores s WHERE s.cover=a.id
	UNION ALL
	SELECT 'editorial',e.kind||'/'||e.slug,e.title FROM editorial_entries e WHERE e.asset_id=a.id`

const assetSQL = `
	SELECT a.id,a.kind,a.name,a.alt,a.status,a.width,a.height,a.size,a.created_at,a.deleted_at,a.error,
		COALESCE((SELECT json_agg(v ORDER BY v.ord) FROM (
			SELECT name,width,height,size,
				CASE name WHEN 'thumbnail' THEN 1 WHEN 'small' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END AS ord
			FROM media_variants WHERE asset_id=a.id
		) v),'[]'::json),`

const withUses = assetSQL + `
		COALESCE((SELECT json_agg(u ORDER BY u.type,u.name,u.id) FROM (` + usesSQL + `) u),'[]'::json)
	FROM media_assets a`

const libraryFilter = `
	WHERE (a.deleted_at IS NOT NULL)=$1 AND ($2='' OR a.kind=$2) AND ($3='' OR a.status=$3)
	AND ($4='' OR strpos(lower(a.name||' '||a.alt),lower($4))>0 OR a.id::text=$4)`

type scanner interface{ Scan(...any) error }

func readAsset(row scanner) (asset, error) {
	var a asset
	var variants, uses []byte
	err := row.Scan(&a.ID, &a.Kind, &a.Name, &a.Alt, &a.Status, &a.Width, &a.Height, &a.Size, &a.CreatedAt, &a.DeletedAt, &a.Error, &variants, &uses)
	if err != nil {
		return a, err
	}
	if err := json.Unmarshal(variants, &a.Variants); err != nil {
		return a, err
	}
	if err := json.Unmarshal(uses, &a.Uses); err != nil {
		return a, err
	}
	for i, v := range a.Variants {
		a.Variants[i].URL = "/media/images/" + strconv.Itoa(a.ID) + "/" + v.Name
	}
	for i, u := range a.Uses {
		if u.Type == "score" {
			a.Uses[i].URL = "/admin?tab=catalog&id=" + url.QueryEscape(u.ID)
		} else {
			kind, slug, _ := strings.Cut(u.ID, "/")
			a.Uses[i].URL = "/admin?tab=" + url.QueryEscape(kind) + "&slug=" + url.QueryEscape(slug)
		}
	}
	return a, nil
}

func readAssets(rows *sql.Rows) ([]asset, error) {
	defer rows.Close()
	items := []asset{}
	for rows.Next() {
		a, err := readAsset(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, a)
	}
	return items, rows.Err()
}

func (s *Service) get(ctx context.Context, id int) (asset, error) {
	return readAsset(s.db.QueryRowContext(ctx, withUses+" WHERE a.id=$1", id))
}

func (s *Service) covers(ctx context.Context) ([]asset, error) {
	rows, err := s.db.QueryContext(ctx, assetSQL+`'[]'::json FROM media_assets a
		WHERE a.kind='cover' AND a.status='ready' AND a.deleted_at IS NULL ORDER BY a.id`)
	if err != nil {
		return nil, err
	}
	return readAssets(rows)
}

func (s *Service) list(ctx context.Context, f filter) (page, error) {
	var out page
	tx, err := s.db.BeginTx(ctx, &sql.TxOptions{ReadOnly: true, Isolation: sql.LevelRepeatableRead})
	if err != nil {
		return out, err
	}
	defer tx.Rollback()
	args := []any{f.deleted, f.kind, f.status, f.query}
	err = tx.QueryRowContext(ctx, "SELECT count(*) FROM media_assets a"+libraryFilter, args...).Scan(&out.Total)
	if err != nil {
		return out, err
	}
	rows, err := tx.QueryContext(ctx, withUses+libraryFilter+`
		ORDER BY a.created_at DESC,a.id DESC LIMIT $5 OFFSET $6`, append(args, f.limit, f.offset)...)
	if err != nil {
		return out, err
	}
	out.Items, err = readAssets(rows)
	if err != nil {
		return out, err
	}
	return out, tx.Commit()
}

func (s *Service) change(ctx context.Context, actor string, id int, action string, m metadata) (asset, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return asset{}, err
	}
	defer tx.Rollback()
	if err := lockModerator(ctx, tx, actor); err != nil {
		return asset{}, err
	}
	// Writers attaching a cover or illustration take a shared row lock.
	// Check references in the *next* statement after acquiring this lock,
	// so a concurrent attachment that just committed is always visible.
	var status string
	var deleted bool
	if err := tx.QueryRowContext(ctx, `
		SELECT status,deleted_at IS NOT NULL FROM media_assets WHERE id=$1 FOR UPDATE`, id).Scan(&status, &deleted); err != nil {
		return asset{}, err
	}
	if deleted != (action == "restore") {
		return asset{}, errConflict
	}
	switch action {
	case "edit":
		if err := m.validate(); err != nil {
			return asset{}, err
		}
		_, err = tx.ExecContext(ctx, "UPDATE media_assets SET name=$2,alt=$3 WHERE id=$1", id, m.Name, m.Alt)
	case "delete":
		if id <= 36 {
			return asset{}, errBuiltIn
		}
		if status == "processing" {
			return asset{}, errConflict
		}
		var used bool
		if err := tx.QueryRowContext(ctx, "SELECT EXISTS("+usesSQL+") FROM media_assets a WHERE a.id=$1", id).Scan(&used); err != nil {
			return asset{}, err
		}
		if used {
			return asset{}, errInUse
		}
		_, err = tx.ExecContext(ctx, "UPDATE media_assets SET deleted_at=now() WHERE id=$1", id)
	case "restore":
		_, err = tx.ExecContext(ctx, "UPDATE media_assets SET deleted_at=NULL WHERE id=$1", id)
	case "retry":
		if status != "failed" {
			return asset{}, errConflict
		}
		_, err = tx.ExecContext(ctx, "UPDATE media_assets SET status='pending',error='' WHERE id=$1", id)
	default:
		return asset{}, sql.ErrNoRows
	}
	if err != nil {
		return asset{}, err
	}
	a, err := readAsset(tx.QueryRowContext(ctx, withUses+" WHERE a.id=$1", id))
	if err != nil {
		return asset{}, err
	}
	return a, tx.Commit()
}
