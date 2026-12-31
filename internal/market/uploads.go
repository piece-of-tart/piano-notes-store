package market

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// stageUpload never holds a database connection while writing to S3. A crash,
// a failed PUT or a later SQL rollback leaves a durable cleanup reservation.
func (s *Server) stageUpload(ctx context.Context, pdf, midi []byte) (string, error) {
	prefix := "uploads/" + randomID()
	if _, err := s.db.ExecContext(ctx, "INSERT INTO upload_cleanup(prefix) VALUES ($1)", prefix); err != nil {
		return "", err
	}
	ctx, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	if err := s.store.Put(ctx, prefix+"/score.pdf", pdf); err != nil {
		return "", err
	}
	if err := s.store.Put(ctx, prefix+"/score.mid", midi); err != nil {
		return "", err
	}
	return prefix, nil
}

// attachUpload runs under the same row lock as the update of the draft.
// Once a collector has claimed a prefix, it can never be published, even
// while an unsuccessful delete is waiting for its next retry.
func attachUpload(ctx context.Context, tx *sql.Tx, prefix, previous string) error {
	result, err := tx.ExecContext(ctx, `
		DELETE FROM upload_cleanup WHERE prefix=$1 AND lease IS NULL AND remove_after>clock_timestamp()`, prefix)
	if err != nil {
		return err
	}
	if n, err := result.RowsAffected(); err != nil {
		return err
	} else if n != 1 {
		return conflict
	}
	if previous != "" {
		// Old installations may contain other namespaces. Only enqueue keys
		// owned by this uploader, never demo data or a published revision.
		_, err = tx.ExecContext(ctx, `
			INSERT INTO upload_cleanup(prefix) SELECT $1::text
			WHERE $1 ~ '^uploads/[0-9a-f]{48}$' ON CONFLICT DO NOTHING`, previous)
	}
	return err
}

type uploadRemover interface {
	DeleteUpload(context.Context, string) error
}

// CollectUpload claims one abandoned pair or superseded draft. A worker
// crash, failed delete or failed acknowledgement leaves a retryable lease.
// Keep the reference check independent of publication state and ownership.
func (s *Server) CollectUpload(ctx context.Context) (bool, error) {
	store, ok := s.store.(uploadRemover)
	if !ok {
		return false, errors.New("upload cleanup requires an object store with deletion support")
	}
	var prefix, lease string
	err := s.db.QueryRowContext(ctx, `
		UPDATE upload_cleanup SET lease=gen_random_uuid(), remove_after=now()+interval '5 minutes'
		WHERE prefix=(
			SELECT q.prefix FROM upload_cleanup q WHERE q.remove_after<=now()
			AND NOT EXISTS (SELECT FROM scores s WHERE s.prefix=q.prefix)
			ORDER BY q.remove_after,q.prefix LIMIT 1 FOR UPDATE SKIP LOCKED
		) RETURNING prefix,lease::text`).Scan(&prefix, &lease)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	attempt, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	if err := store.DeleteUpload(attempt, prefix); err != nil {
		return true, err
	}
	_, err = s.db.ExecContext(ctx, "DELETE FROM upload_cleanup WHERE prefix=$1 AND lease=$2", prefix, lease)
	return true, err
}
