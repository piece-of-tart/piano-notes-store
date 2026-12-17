package market

import (
	"context"
	"database/sql"
	"errors"

	"piano/contracts"
)

// Job is a time-limited claim on one uploaded pair.
type Job struct {
	Prefix  string
	Attempt int
	id      string
	lease   string
}

func (s *Server) Claim(ctx context.Context) (*Job, error) {
	job := Job{lease: randomID()}
	err := s.db.QueryRowContext(ctx, `
		WITH candidate AS (
			SELECT id FROM scores WHERE state='processing' AND (lease_until IS NULL OR lease_until<now())
			ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 1
		) UPDATE scores s SET lease=$1,lease_until=now()+interval '2 minutes'
		FROM candidate c WHERE c.id=s.id
		RETURNING s.id,s.prefix,s.storage_failures+1`, job.lease).Scan(&job.id, &job.Prefix, &job.Attempt)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &job, nil
}

// StorageFailure only charges an explicit read/write failure against the
// current upload. Clearing the lease prevents a duplicate report or a late
// acknowledgement from interfering with the next attempt.
func (s *Server) StorageFailure(ctx context.Context, job *Job) error {
	const maxAttempts = 3
	if job.Attempt >= maxAttempts {
		return s.Complete(ctx, job, 0, 0, 0, nil, "После трёх попыток не удалось обработать файлы из-за сбоя хранилища. Загрузите PDF и MIDI заново.")
	}
	_, err := s.db.ExecContext(ctx, `
		UPDATE scores SET storage_failures=storage_failures+1,
			lease=NULL,lease_until=now()+(storage_failures+1)*interval '5 seconds'
		WHERE id=$1 AND lease=$2 AND state='processing'`, job.id, job.lease)
	return err
}

func keyboardBounds(keys *contracts.Keyboard) (*int, *int) {
	if keys == nil {
		return nil, nil
	}
	return &keys.Low, &keys.High
}

// Complete ignores stale or duplicate acknowledgements after a worker crash.
func (s *Server) Complete(ctx context.Context, job *Job, pages, durationMs, previewMs int, keyboard *contracts.Keyboard, problem string) error {
	state, label := "ready", "Файлы готовы"
	if problem != "" {
		state, label = "draft", "Ошибка обработки"
		pages, durationMs, previewMs = 0, 0, 0
		keyboard = nil
	}
	low, high := keyboardBounds(keyboard)
	return transaction(ctx, s.db, func(tx *sql.Tx) error {
		result, err := tx.ExecContext(ctx, `
			UPDATE scores SET state=$3,pages=$4,duration_ms=$5,preview_ms=$6,reason=$7,
				keyboard_low=$8,keyboard_high=$9,lease=NULL,lease_until=NULL,storage_failures=0
			WHERE id=$1 AND lease=$2 AND state='processing'`,
			job.id, job.lease, state, pages, durationMs, previewMs, problem, low, high)
		if err != nil {
			return err
		}
		if n, err := result.RowsAffected(); err != nil || n == 0 {
			return err
		}
		return history(ctx, tx, job.id, "", label, problem)
	})
}
