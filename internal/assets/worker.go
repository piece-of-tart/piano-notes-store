package assets

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

type job struct {
	id                   int
	lease, key, checksum string
}

func (s *Service) claim(ctx context.Context) (job, error) {
	var j job
	err := s.db.QueryRowContext(ctx, `
		UPDATE media_assets SET status='processing', lease=gen_random_uuid()::text, lease_until=now()+interval '2 minutes'
		WHERE id=(
			SELECT id FROM media_assets WHERE deleted_at IS NULL
				AND (status='pending' OR (status='processing' AND lease_until<now()))
			ORDER BY created_at,id LIMIT 1 FOR UPDATE SKIP LOCKED
		) RETURNING id,lease,original_key,checksum`).Scan(&j.id, &j.lease, &j.key, &j.checksum)
	return j, err
}

func (s *Service) derive(ctx context.Context, j job) ([]object, error) {
	ctx, cancel := context.WithTimeout(ctx, time.Minute)
	defer cancel()
	data, err := s.store.Get(ctx, j.key)
	if err != nil || digest(data) != j.checksum {
		return nil, errUnavailable
	}
	files, err := render(ctx, data)
	if err != nil {
		return nil, errImage
	}
	if err := s.stage(ctx, files); err != nil {
		return nil, err
	}
	return files, nil
}

// ProcessNext performs one conversion or cleanup operation. Processing errors
// are recorded for the moderator, while a crash leaves a reclaimable lease.
func (s *Service) ProcessNext(ctx context.Context) (bool, error) {
	j, err := s.claim(ctx)
	if errors.Is(err, sql.ErrNoRows) {
		return s.collect(ctx)
	}
	if err != nil {
		return false, err
	}
	files, err := s.derive(ctx, j)
	if err != nil {
		if ctx.Err() != nil {
			return true, ctx.Err()
		}
		message := errUnavailable.Error()
		if errors.Is(err, errImage) {
			message = "Не удалось обработать изображение. Проверьте исходный файл"
		}
		_, err = s.db.ExecContext(ctx, `
			UPDATE media_assets SET status='failed',error=$3,lease=NULL,lease_until=NULL
			WHERE id=$1 AND lease=$2`, j.id, j.lease, message)
		return true, err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return true, err
	}
	defer tx.Rollback()
	var id int
	err = tx.QueryRowContext(ctx, `
		UPDATE media_assets SET status='ready',error='',lease=NULL,lease_until=NULL
		WHERE id=$1 AND lease=$2 AND deleted_at IS NULL RETURNING id`, j.id, j.lease).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return true, nil
	}
	if err != nil {
		return true, err
	}
	if err := publish(ctx, tx, id, files); err != nil {
		return true, err
	}
	return true, tx.Commit()
}

type remover interface {
	Delete(context.Context, string) error
}

// Retire metadata and enqueue the objects atomically. Physical deletion is
// retried independently, so a failed DELETE can never break a restored image.
func (s *Service) collect(ctx context.Context) (bool, error) {
	store, ok := s.store.(remover)
	if !ok {
		return false, nil
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	var id int
	err = tx.QueryRowContext(ctx, `
		SELECT id FROM media_assets WHERE id>=1000 AND deleted_at<now()-interval '30 days'
		ORDER BY deleted_at LIMIT 1 FOR UPDATE SKIP LOCKED`).Scan(&id)
	if err == nil {
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO media_cleanup(object_key)
			SELECT original_key FROM media_assets WHERE id=$1
			UNION ALL SELECT object_key FROM media_variants WHERE asset_id=$1`, id); err != nil {
			return true, err
		}
		if _, err := tx.ExecContext(ctx, "DELETE FROM media_assets WHERE id=$1", id); err != nil {
			return true, err
		}
		return true, tx.Commit()
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return false, err
	}
	var key string
	err = tx.QueryRowContext(ctx, `
		SELECT object_key FROM media_cleanup WHERE remove_after<=now()
		ORDER BY remove_after LIMIT 1 FOR UPDATE SKIP LOCKED`).Scan(&key)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	child, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	if err := store.Delete(child, key); err != nil {
		if _, err := tx.ExecContext(ctx, "UPDATE media_cleanup SET remove_after=now()+interval '5 minutes' WHERE object_key=$1", key); err != nil {
			return true, err
		}
		return true, errors.Join(errUnavailable, tx.Commit())
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM media_cleanup WHERE object_key=$1", key); err != nil {
		return true, err
	}
	return true, tx.Commit()
}
