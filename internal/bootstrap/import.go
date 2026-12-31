package bootstrap

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"log"
	"os"
	"path/filepath"

	"golang.org/x/sync/errgroup"
	"piano/contracts"
	"piano/internal/assets"
	"piano/internal/editorial"
	"piano/internal/market"
	"piano/internal/media"
	"piano/internal/seeddata"
)

// Storage adds metadata checks for already published renditions. Only the
// importer needs them, so other callers can keep using contracts.Storage.
type Storage interface {
	contracts.Storage
	CheckObject(context.Context, string) error
}

type importer struct {
	db       *sql.DB
	store    Storage
	server   *market.Server
	images   *assets.Service
	metadata seeddata.Metadata
}

func Import(ctx context.Context, db *sql.DB, store Storage, root string) error {
	// Serialize imports of the same stable IDs. Rollback releases the
	// transaction-scoped lock even when a command is interrupted.
	lock, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer lock.Rollback()
	if _, err = lock.ExecContext(ctx, "SELECT pg_advisory_xact_lock(73510433)"); err != nil {
		return err
	}
	metadata, err := seeddata.Load(root)
	if err != nil {
		return err
	}
	a := &importer{db, store, market.New(db, store, ""), assets.New(db, store), metadata}

	originals, classics, adaptations, err := media.LoadEditions(filepath.Join(root, "editions"))
	if err != nil {
		return err
	}
	guides, err := os.ReadFile(filepath.Join(root, "guides.json"))
	if err != nil {
		return err
	}
	var guideObject map[string]json.RawMessage
	if err = json.Unmarshal(guides, &guideObject); err != nil || guideObject == nil {
		return fmt.Errorf("invalid guides.json")
	}
	data, err := os.ReadFile(filepath.Join(root, "editorial.json"))
	if err != nil {
		return err
	}
	var entries []editorial.Entry
	if err = json.Unmarshal(data, &entries); err != nil {
		return err
	}
	if err = Images(ctx, root, a.images); err != nil {
		return err
	}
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
	pieces := append(originals, classics...)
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
				Cover: metadata.Cover(d.Number), Title: d.Title, Composer: d.Composer, Level: d.Level,
			}
			original := i < len(originals)
			v.Price = d.Price
			v.Genres = metadata.Tags(d.Number)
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

	for _, d := range adaptations {
		v := contracts.Score{
			ID: market.DemoScoreID(d.Number), Cover: (d.Base-1)%12 + 1,
			Title: d.Title, Composer: d.Composer, Arranger: d.Arranger, Level: d.Level, Genres: metadata.Tags(d.Base),
		}
		if err := a.seedScore(ctx, seller, v, d, false); err != nil {
			return fmt.Errorf("загрузка аранжировки «%s»: %w", d.Title, err)
		}
	}
	sources := make([]editorial.Source, 0, len(classics)+len(adaptations))
	for _, d := range append(classics, adaptations...) {
		sources = append(sources, editorial.Source{Number: d.Number, Base: d.Base, Title: d.Title, Composer: d.Composer, Level: d.Level, Mutopia: d.Mutopia, Source: d.Source, Arranger: d.Arranger, Excerpt: d.Excerpt})
	}
	if err = editorial.SeedSources(ctx, db, sources, guides); err != nil {
		return err
	}
	if err := editorial.Seed(ctx, a.db, entries); err != nil {
		return err
	}
	log.Printf("Загружено пьес: %d, из них бесплатных: %d, дополнительных аранжировок: %d. Подготовлены три учебных аккаунта", len(pieces), len(pieces)-len(originals), len(adaptations))
	return nil
}

func (a *importer) seedScore(ctx context.Context, seller string, v contracts.Score, d media.Demo, original bool) error {
	prefix := "demo/" + v.ID
	existing, err := a.existing(ctx, seller, v.ID, prefix, d)
	if err != nil || existing {
		return err
	}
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
	if err = media.SaveDerived(ctx, a.store, prefix, result); err != nil {
		return err
	}
	v.Pages, v.DurationMs, v.PreviewMs = result.Pages, result.Full.DurationMs, result.Preview.DurationMs
	v.Excerpt = d.Excerpt
	v.Tonality = a.metadata.Tonalities[d.Number]
	v.Keyboard = result.Full.Keyboard()
	if d.Base != 0 {
		return a.server.PublishDemoArrangement(ctx, seller, v, prefix, market.DemoScoreID(d.Base))
	}
	return a.server.PublishDemo(ctx, seller, v, prefix)
}
