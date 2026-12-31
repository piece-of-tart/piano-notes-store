package main

import (
	"context"
	"errors"
	"flag"
	"log"
	"os"
	"time"

	"piano/internal/bootstrap"
	"piano/internal/migrations/schema"
	"piano/internal/platform"
	"piano/internal/platform/objectstore"
)

func run(ctx context.Context, create bool) error {
	switch os.Getenv("APP_ENV") {
	case "", "development", "test", "demo":
	default:
		return errors.New("import requires a development, test or demo environment")
	}
	db, err := platform.OpenDB()
	if err != nil {
		return err
	}
	defer db.Close()
	startup, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	if err = schema.CheckSeed(startup, db); err != nil {
		return err
	}
	store, err := objectstore.Connect(startup, create)
	if err != nil {
		return err
	}
	cancel()
	return bootstrap.Import(ctx, db, store, platform.Env("SEED_ROOT", "seed"))
}

func main() {
	create := flag.Bool("init-storage", false, "create the demo bucket if it does not exist")
	flag.Parse()
	ctx, cancel := platform.SignalContext()
	defer cancel()
	if err := run(ctx, *create); err != nil {
		log.Fatal(err)
	}
}
