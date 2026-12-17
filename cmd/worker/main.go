package main

import (
	"context"
	"errors"
	"log"
	"time"

	"piano/internal/assets"
	"piano/internal/jobs"
	"piano/internal/market"
	"piano/internal/migrations/schema"
	"piano/internal/platform"
	"piano/internal/platform/objectstore"
)

func run(ctx context.Context) error {
	db, err := platform.OpenDB()
	if err != nil {
		return err
	}
	defer db.Close()
	startup, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	if err = schema.Check(startup, db); err != nil {
		return err
	}
	store, err := objectstore.Connect(startup, false)
	if err != nil {
		return err
	}
	cancel()
	runner := jobs.Runner{Editions: market.New(db, store, ""), Images: assets.New(db, store), Store: store}
	return runner.Run(ctx)
}

func main() {
	ctx, cancel := platform.SignalContext()
	defer cancel()
	if err := run(ctx); err != nil && !errors.Is(err, context.Canceled) {
		log.Fatal(err)
	}
}
