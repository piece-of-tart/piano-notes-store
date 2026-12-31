package editorial

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
)

// Source carries public attribution and stable links for teaching guides.
// It deliberately contains no private storage key or playable file.
type Source struct {
	Number   int    `json:"number"`
	Base     int    `json:"base,omitempty"`
	Title    string `json:"title"`
	Composer string `json:"composer"`
	Level    int    `json:"level"`
	Mutopia  int    `json:"mutopia,omitempty"`
	Source   string `json:"source"`
	Arranger string `json:"arranger,omitempty"`
	Excerpt  bool   `json:"excerpt,omitempty"`
}

type Catalog struct {
	Items        []Entry         `json:"items"`
	Classics     []Source        `json:"classics"`
	Arrangements []Source        `json:"arrangements"`
	GuideData    json.RawMessage `json:"guideData"`
}

func ReadCatalog(ctx context.Context, db *sql.DB, all bool) (Catalog, error) {
	c := Catalog{Classics: []Source{}, Arrangements: []Source{}, GuideData: json.RawMessage("{}")}
	var err error
	if c.Items, err = List(ctx, db, all); err != nil {
		return Catalog{}, err
	}
	if err = db.QueryRowContext(ctx, "SELECT data FROM edition_guides WHERE id=1").Scan(&c.GuideData); err != nil && !errors.Is(err, sql.ErrNoRows) {
		return Catalog{}, err
	}
	rows, err := db.QueryContext(ctx, `
 SELECT number,coalesce(base,0),title,composer,level,coalesce(mutopia,0),source,arranger,excerpt
 FROM edition_sources ORDER BY number`)
	if err != nil {
		return Catalog{}, err
	}
	defer rows.Close()
	for rows.Next() {
		var s Source
		if err := rows.Scan(&s.Number, &s.Base, &s.Title, &s.Composer, &s.Level, &s.Mutopia, &s.Source, &s.Arranger, &s.Excerpt); err != nil {
			return Catalog{}, err
		}
		if s.Base == 0 {
			c.Classics = append(c.Classics, s)
		} else {
			c.Arrangements = append(c.Arrangements, s)
		}
	}
	return c, rows.Err()
}

func SeedSources(ctx context.Context, db *sql.DB, sources []Source, guides json.RawMessage) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for _, s := range sources {
		if _, err = tx.ExecContext(ctx, `INSERT INTO edition_sources(number,base,title,composer,level,mutopia,source,arranger,excerpt)
   VALUES($1,nullif($2::integer,0),$3,$4,$5,nullif($6::integer,0),$7,$8,$9) ON CONFLICT(number) DO NOTHING`, s.Number, s.Base, s.Title, s.Composer, s.Level, s.Mutopia, s.Source, s.Arranger, s.Excerpt); err != nil {
			return err
		}
	}
	if _, err = tx.ExecContext(ctx, `INSERT INTO edition_guides(id,data) VALUES(1,$1) ON CONFLICT(id) DO NOTHING`, guides); err != nil {
		return err
	}
	return tx.Commit()
}
