// Package jobs dispatches one item of each queue per turn, with bounded retries.
package jobs

import (
	"context"
	"log/slog"
	"time"

	"piano/contracts"
	"piano/internal/market"
	"piano/internal/media"
)

type EditionQueue interface {
	Claim(context.Context) (*market.Job, error)
	CollectUpload(context.Context) (bool, error)
	StorageFailure(context.Context, *market.Job) error
	Complete(context.Context, *market.Job, int, int, int, *contracts.Keyboard, string) error
}
type ImageQueue interface {
	ProcessNext(context.Context) (bool, error)
}
type Runner struct {
	Editions EditionQueue
	Images   ImageQueue
	Store    contracts.Storage
}

func (a *Runner) process(parent context.Context, j *market.Job) error {
	ctx, cancel := context.WithTimeout(parent, time.Minute)
	defer cancel()
	storageFailure := func(operation string) error {
		if err := parent.Err(); err != nil {
			return err
		}
		slog.Warn("Сбой хранилища при обработке нот", "event", "score_storage_error", "operation", operation, "attempt", j.Attempt)
		// The storage call itself may have exhausted the processing deadline.
		report, stop := context.WithTimeout(parent, 5*time.Second)
		defer stop()
		return a.Editions.StorageFailure(report, j)
	}
	pdf, err := a.Store.Get(ctx, j.Prefix+"/score.pdf")
	if err != nil {
		return storageFailure("чтение PDF")
	}
	mid, err := a.Store.Get(ctx, j.Prefix+"/score.mid")
	if err != nil {
		return storageFailure("чтение MIDI")
	}
	result, err := media.Process(ctx, pdf, mid)
	if err != nil {
		// The processing deadline can expire while Poppler is running.
		// Record a terminal media failure under a fresh bounded deadline,
		// but leave the lease for another worker on process shutdown.
		if parent.Err() != nil {
			return parent.Err()
		}
		report, stop := context.WithTimeout(parent, 5*time.Second)
		defer stop()
		return a.Editions.Complete(report, j, 0, 0, 0, nil, err.Error())
	}
	if err = media.SaveDerived(ctx, a.Store, j.Prefix, result); err != nil {
		return storageFailure("сохранение результата")
	}
	return a.Editions.Complete(ctx, j, result.Pages, result.Full.DurationMs, result.Preview.DurationMs, result.Full.Keyboard(), "")
}

func (a *Runner) Run(ctx context.Context) error {
	slog.Info("Обработчик нот готов", "event", "worker_ready")
	for ctx.Err() == nil {
		// One task from each queue per turn prevents a large image batch
		// from starving a seller's upload and vice versa.
		processed, imageErr := a.Images.ProcessNext(ctx)
		if imageErr != nil && ctx.Err() == nil {
			slog.Warn("Очередь изображений временно недоступна", "event", "image_queue_error")
		}
		if ctx.Err() != nil {
			return nil
		}
		cleaned, cleanupErr := a.Editions.CollectUpload(ctx)
		if cleanupErr != nil && ctx.Err() == nil {
			slog.Warn("Не удалось удалить неиспользованные файлы загрузки", "event", "upload_cleanup_error")
		}
		if ctx.Err() != nil {
			return nil
		}
		j, err := a.Editions.Claim(ctx)
		if err == nil && j == nil && (processed || cleaned) && imageErr == nil && cleanupErr == nil {
			continue
		}
		if err == nil && j != nil {
			err = a.process(ctx, j)
			if err == nil {
				continue
			}
		}
		// If PostgreSQL is unavailable, the lease expires after two minutes.
		delay := 450 * time.Millisecond
		if err != nil && ctx.Err() == nil {
			slog.Warn("Очередь временно недоступна, задание будет повторено", "event", "score_queue_error")
			delay = 3 * time.Second
		}
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(delay):
		}
	}
	return nil
}
