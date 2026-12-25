package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"log"
	"os"
	"time"

	"piano/internal/market"
	"piano/internal/migrations/schema"
	"piano/internal/platform"
	"piano/internal/reconcile"
)

type salesStatus struct {
	Paused bool `json:"paused"`
}

// The operator must be able to stop new orders even during an object
// storage outage. Neither command initializes a bucket or migrates the DB.
func operate(ctx context.Context, db *sql.DB, args []string, input io.Reader, output io.Writer) error {
	enc := json.NewEncoder(output)
	if len(args) == 0 {
		return errors.New("admin grant | sales | reconcile")
	}
	if args[0] == "grant" {
		if len(args) != 3 {
			return errors.New("grant <email> <buyer|seller|moderator|admin>")
		}
		return market.New(db, nil, "").Grant(ctx, args[1], args[2])
	}
	if args[0] == "sales" {
		if len(args) != 2 {
			return errors.New("sales pause | resume | status")
		}
		srv := market.New(db, nil, "")
		switch args[1] {
		case "pause", "resume":
			if err := srv.SetSalesPaused(ctx, args[1] == "pause"); err != nil {
				return err
			}
		case "status":
		default:
			return errors.New("sales pause | resume | status")
		}
		paused, err := srv.SalesPaused(ctx)
		if err != nil {
			return err
		}
		return enc.Encode(salesStatus{Paused: paused})
	}
	if len(args) != 3 || args[0] != "reconcile" {
		return errors.New("reconcile <from-RFC3339> <until-RFC3339> < orders.csv")
	}
	from, err1 := time.Parse(time.RFC3339, args[1])
	until, err2 := time.Parse(time.RFC3339, args[2])
	if err1 != nil || err2 != nil || !until.After(from) {
		return errors.New("укажите начало и конец интервала в RFC3339")
	}
	report, err := reconcile.Compare(ctx, db, from, until, input)
	if err != nil {
		return err
	}
	if err = enc.Encode(report); err != nil {
		return err
	}
	if !report.OK() {
		return errors.New("найдены расхождения с реестром")
	}
	return nil
}

func run(ctx context.Context) error {
	db, err := platform.OpenDB()
	if err != nil {
		return err
	}
	defer db.Close()
	if err := schema.Check(ctx, db); err != nil {
		return err
	}
	return operate(ctx, db, os.Args[1:], os.Stdin, os.Stdout)
}

func main() {
	ctx, cancel := platform.SignalContext()
	defer cancel()
	if err := run(ctx); err != nil {
		log.Fatal(err)
	}
}
