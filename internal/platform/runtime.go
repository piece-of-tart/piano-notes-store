// Package platform contains the process lifecycle and database configuration.
// Opening a connection never runs migrations or imports demonstration data.
package platform

import (
	"context"
	"database/sql"
	"errors"
	"log/slog"
	"os"
	"os/signal"
	"syscall"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
)

func SignalContext() (context.Context, context.CancelFunc) {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stderr, nil)))
	return signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
}

func Env(name, fallback string) string {
	if s := os.Getenv(name); s != "" {
		return s
	}
	return fallback
}

func OpenDB() (*sql.DB, error) {
	if os.Getenv("APP_ENV") == "production" && os.Getenv("DATABASE_URL") == "" {
		return nil, errors.New("DATABASE_URL is required in production")
	}
	db, err := sql.Open("pgx", Env("DATABASE_URL", "postgres://piano:piano-local@127.0.0.1:54461/piano?sslmode=disable"))
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(15)
	db.SetMaxIdleConns(5)
	db.SetConnMaxIdleTime(5 * time.Minute)
	db.SetConnMaxLifetime(30 * time.Minute)
	return db, nil
}
