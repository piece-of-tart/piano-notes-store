package bootstrap

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"fmt"

	"piano/internal/media"
)

// No in-place updates of an already published edition, including its derived
// tracks. A changed PDF or MIDI requires its own edition and review.
func (a *importer) existing(ctx context.Context, seller, id, prefix string, d media.Demo) (bool, error) {
	var sameEdition bool
	err := a.db.QueryRowContext(ctx, `SELECT s.prefix=$2 AND w.seller_id=$3 AND s.work_id=s.id
   FROM scores s JOIN works w ON w.id=s.work_id WHERE s.id=$1`, id, prefix, seller).Scan(&sameEdition)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if !sameEdition {
		return true, fmt.Errorf("edition %s belongs to a different publication", id)
	}
	return true, verifyEdition(ctx, a.store, prefix, d)
}

type reader interface {
	Get(context.Context, string) ([]byte, error)
	CheckObject(context.Context, string) error
}

func verifyEdition(ctx context.Context, store reader, prefix string, d media.Demo) error {
	for _, file := range []struct {
		name string
		data []byte
	}{{"score.pdf", d.PDF}, {"score.mid", d.MIDI}} {
		b, err := store.Get(ctx, prefix+"/"+file.name)
		if err != nil {
			return fmt.Errorf("edition %d: verify %s: %w", d.Number, file.name, err)
		}
		if !bytes.Equal(b, file.data) {
			return fmt.Errorf("edition %d: different %s, publish as a new edition", d.Number, file.name)
		}
	}
	// Older releases have no checksums for renditions. Check their presence
	// without downloading them or replacing already purchased content.
	for _, name := range []string{"full.json", "preview.json", "preview.png"} {
		if err := store.CheckObject(ctx, prefix+"/"+name); err != nil {
			return fmt.Errorf("edition %d: verify %s: %w", d.Number, name, err)
		}
	}
	return nil
}
