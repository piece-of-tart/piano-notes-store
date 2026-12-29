package main

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"time"

	"golang.org/x/sync/errgroup"
	"piano/contracts"
	"piano/internal/market"
	"piano/internal/media"
)

func (a *app) saveDerived(ctx context.Context, prefix string, result media.Result) error {
	for name, track := range map[string]media.Track{"full": result.Full, "preview": result.Preview} {
		data, err := json.Marshal(track)
		if err != nil {
			return err
		}
		if err = a.store.Put(ctx, prefix+"/"+name+".json", data); err != nil {
			return err
		}
	}
	return a.store.Put(ctx, prefix+"/preview.png", result.Image)
}

func (a *app) process(parent context.Context, j *market.Job) error {
	ctx, cancel := context.WithTimeout(parent, time.Minute)
	defer cancel()
	storageFailure := func(operation string) error {
		if err := parent.Err(); err != nil {
			return err
		}
		log.Printf("Сбой хранилища при обработке нот (%s), попытка %d", operation, j.Attempt)
		// The storage call itself may have exhausted the processing deadline.
		report, stop := context.WithTimeout(parent, 5*time.Second)
		defer stop()
		return a.server.StorageFailure(report, j)
	}
	pdf, err := a.store.Get(ctx, j.Prefix+"/score.pdf")
	if err != nil {
		return storageFailure("чтение PDF")
	}
	mid, err := a.store.Get(ctx, j.Prefix+"/score.mid")
	if err != nil {
		return storageFailure("чтение MIDI")
	}
	result, err := media.Process(ctx, pdf, mid)
	if err != nil {
		return a.server.Complete(ctx, j, 0, 0, 0, nil, err.Error())
	}
	if err = a.saveDerived(ctx, j.Prefix, result); err != nil {
		return storageFailure("сохранение результата")
	}
	return a.server.Complete(ctx, j, result.Pages, result.Full.DurationMs, result.Preview.DurationMs, result.Full.Keyboard(), "")
}

func (a *app) worker(ctx context.Context) error {
	log.Print("Обработчик нот готов")
	for ctx.Err() == nil {
		j, err := a.server.Claim(ctx)
		if err == nil && j != nil {
			err = a.process(ctx, j)
			if err == nil {
				continue
			}
		}
		// If PostgreSQL is unavailable, the lease expires after two minutes.
		delay := 450 * time.Millisecond
		if err != nil && ctx.Err() == nil {
			log.Print("Очередь временно недоступна, задание будет повторено")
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

func (a *app) seed(ctx context.Context) error {
	var seller string
	for _, role := range []string{"seller", "moderator", "buyer"} {
		name := map[string]string{"seller": "Студия", "moderator": "Редактор", "buyer": "Слушатель"}[role]
		u, err := a.server.Seed(ctx, role+"@piano.test", name, "piano-demo", role)
		if err != nil {
			return err
		}
		if role == "seller" {
			seller = u.ID
		}
	}
	levels := []int{2, 1, 3, 2, 2, 1, 2, 2, 3, 1, 3, 1}
	prices := []int{290, 190, 390, 250, 290, 150, 350, 240, 310, 190, 390, 190}
	originals := media.Demos()
	pieces := append(originals, media.Classics()...)
	// Bound simultaneous Poppler renders and storage writes on cold starts.
	group, work := errgroup.WithContext(ctx)
	group.SetLimit(4)
	for i, d := range pieces {
		if work.Err() != nil {
			break
		}
		group.Go(func() error {
			v := contracts.Score{
				ID:    market.DemoScoreID(d.Number),
				Cover: market.DemoCover(d.Number), Title: d.Title, Composer: d.Composer, Level: d.Level,
			}
			original := i < len(originals)
			if original {
				v.Level, v.Price = levels[i], prices[i]*100
			}
			v.Genres = market.DemoGenres(d.Number)
			if err := a.seedScore(work, seller, v, d, original); err != nil {
				return fmt.Errorf("загрузка «%s»: %w", d.Title, err)
			}
			return nil
		})
	}
	if err := group.Wait(); err != nil {
		return err
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	// Each adaptation refers to an existing work. Wait for the primary
	// editions to commit before the first insert on an empty database.
	adaptations := media.Arrangements()
	for _, d := range adaptations {
		v := contracts.Score{
			ID: market.DemoScoreID(d.Number), Cover: (d.Base-1)%12 + 1,
			Title: d.Title, Composer: d.Composer, Arranger: d.Arranger, Level: d.Level, Genres: market.DemoGenres(d.Base),
		}
		if err := a.seedScore(ctx, seller, v, d, false); err != nil {
			return fmt.Errorf("загрузка аранжировки «%s»: %w", d.Title, err)
		}
	}
	log.Printf("Загружено пьес: %d, из них бесплатных: %d, дополнительных аранжировок: %d. Подготовлены три учебных аккаунта", len(pieces), len(pieces)-len(originals), len(adaptations))
	return nil
}

func (a *app) seedScore(ctx context.Context, seller string, v contracts.Score, d media.Demo, original bool) error {
	prefix := "demo/" + v.ID
	result, err := media.Process(ctx, d.PDF, d.MIDI)
	if err != nil {
		return err
	}
	if original {
		result = media.PerformDemo(result)
	} else if d.Mutopia != 0 {
		result = media.PerformClassical(d.Mutopia, result)
	}
	if err = a.store.Put(ctx, prefix+"/score.pdf", d.PDF); err != nil {
		return err
	}
	if err = a.store.Put(ctx, prefix+"/score.mid", d.MIDI); err != nil {
		return err
	}
	if err = a.saveDerived(ctx, prefix, result); err != nil {
		return err
	}
	v.Pages, v.DurationMs, v.PreviewMs = result.Pages, result.Full.DurationMs, result.Preview.DurationMs
	v.Excerpt = d.Excerpt
	v.Tonality = market.DemoTonality(d.Number)
	v.Keyboard = result.Full.Keyboard()
	if d.Base != 0 {
		return a.server.PublishDemoArrangement(ctx, seller, v, prefix, market.DemoScoreID(d.Base))
	}
	return a.server.PublishDemo(ctx, seller, v, prefix)
}
