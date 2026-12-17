package market

import (
	"context"
	"database/sql"
	"fmt"
	"piano/contracts"
)

func DemoScoreID(number int) string {
	return fmt.Sprintf("10000000-0000-4000-8000-%012d", number)
}

func (s *Server) PublishDemo(ctx context.Context, sellerID string, v contracts.Score, prefix string) error {
	return s.PublishDemoArrangement(ctx, sellerID, v, prefix, "")
}

func (s *Server) PublishDemoArrangement(ctx context.Context, sellerID string, v contracts.Score, prefix, parent string) error {
	if v.WorkID == "" {
		v.WorkID = v.ID
	}
	return transaction(ctx, s.db, func(tx *sql.Tx) error {
		if parent != "" {
			// A repeated seed only refreshes metadata on the exact edition.
			// Withdrawn or superseded editions must stay withdrawn.
			var existing bool
			if err := tx.QueryRowContext(ctx, `
				SELECT EXISTS(SELECT 1 FROM scores WHERE id=$1 AND work_id=$2)`, v.ID, v.WorkID).Scan(&existing); err != nil {
				return err
			}
			if !existing {
				root, err := newArrangementRoot(ctx, tx, parent, sellerID, v)
				switch err {
				case missing, arrangementTitleConflict, arrangementLevelConflict:
					// Respect sales and editorial changes made since the original seed.
					return nil
				case nil:
					parent = root
				default:
					return err
				}
			}
		}
		_, err := tx.ExecContext(ctx, "INSERT INTO works(id,seller_id,arrangement_of) VALUES ($1,$2,NULLIF($3,'')) ON CONFLICT DO NOTHING", v.WorkID, sellerID, parent)
		if err != nil {
			return err
		}
		low, high := keyboardBounds(v.Keyboard)
		_, err = tx.ExecContext(ctx, `
			INSERT INTO scores(id,work_id,title,composer,arranger,level,price,cover,pages,duration_ms,preview_ms,prefix,genres,
				keyboard_low,keyboard_high,excerpt,tonality,state,published_at)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,COALESCE($13::text[],'{}'),$14,$15,$16,$17,'published',now())
			ON CONFLICT (id) DO UPDATE SET genres=EXCLUDED.genres,excerpt=EXCLUDED.excerpt,tonality=EXCLUDED.tonality,
				keyboard_low=EXCLUDED.keyboard_low,keyboard_high=EXCLUDED.keyboard_high
			WHERE scores.work_id=EXCLUDED.work_id AND scores.prefix=EXCLUDED.prefix
				AND (scores.genres,scores.keyboard_low,scores.keyboard_high,scores.excerpt,scores.tonality)
				IS DISTINCT FROM (EXCLUDED.genres,EXCLUDED.keyboard_low,EXCLUDED.keyboard_high,EXCLUDED.excerpt,EXCLUDED.tonality)`,
			v.ID, v.WorkID, v.Title, v.Composer, v.Arranger, v.Level, v.Price, v.Cover, v.Pages, v.DurationMs, v.PreviewMs, prefix, v.Genres, low, high, v.Excerpt, v.Tonality)
		if err != nil || parent != "" || v.ID != v.WorkID || prefix != "demo/"+v.ID {
			return err
		}
		// On reseed, replace only the original default on the seeded edition.
		// Preserve custom artwork, even when refreshing other metadata.
		var number int
		if _, scanErr := fmt.Sscanf(v.ID, "10000000-0000-4000-8000-%012d", &number); scanErr == nil && number > 0 && v.ID == DemoScoreID(number) {
			_, err = tx.ExecContext(ctx, `
   UPDATE scores SET cover=$2 FROM works w
   WHERE scores.id=$1 AND scores.work_id=w.id AND w.id=$1 AND w.seller_id=$3
    AND scores.prefix=$4 AND scores.cover=$5 AND NOT scores.custom_cover AND scores.cover<>$2`,
				v.ID, v.Cover, sellerID, prefix, (number-1)%12+1)
		}
		return err
	})
}
