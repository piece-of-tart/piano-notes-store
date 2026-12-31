// Command migrate upgrades the configured PostgreSQL database without
// opening an object storage connection or importing any demo content.
package main

import (
	"context"
	"errors"
	"flag"
	"log"
	"time"

	"piano/internal/migrations"
	"piano/internal/migrations/schema"
	"piano/internal/platform"
)

func run(ctx context.Context, role string, strict bool) error {
	db, err := platform.OpenDB()
	if err != nil {
		return err
	}
	defer db.Close()
	err = migrations.ApplyWithRole(ctx, db, role)
	if !strict && errors.Is(err, migrations.ErrSeedRequired) {
		log.Print(err)
		return nil
	}
	if err != nil {
		return err
	}
	log.Printf("database schema is at version %d", schema.Current)
	return nil
}

func main() {
	role := flag.String("runtime-role", "", "grant application data access to this existing PostgreSQL role")
	strict := flag.Bool("strict", false, "fail if importing the unversioned pilot's covers is still required")
	timeout := flag.Duration("timeout", 5*time.Minute, "deadline including waiting for the migration lock")
	flag.Parse()
	if flag.NArg() != 0 || *timeout <= 0 {
		log.Fatal("usage: migrate [-runtime-role name] [-strict] [-timeout duration]")
	}
	ctx, stop := platform.SignalContext()
	defer stop()
	ctx, cancel := context.WithTimeout(ctx, *timeout)
	defer cancel()
	if err := run(ctx, *role, *strict); err != nil {
		log.Fatal(err)
	}
}
