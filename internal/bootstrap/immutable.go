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
	return true, verifyOriginals(ctx, a.store, prefix, d)
}

type reader interface {
	Get(context.Context, string) ([]byte, error)
}

func verifyOriginals(ctx context.Context, store reader, prefix string, d media.Demo) error {
	for _, file := range []struct {
		name string
		data []byte
	}{{"score.pdf", d.PDF}, {"score.mid", d.MIDI}} {
		b, err := store.Get(ctx, prefix+"/"+file.name)
		if err != nil {
			return fmt.Errorf("verify %s: %w", file.name, err)
		}
		if !bytes.Equal(b, file.data) {
			return fmt.Errorf("edition %d: different %s, publish as a new edition", d.Number, file.name)
		}
	}
	return nil
}
