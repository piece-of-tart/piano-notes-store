package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"time"

	"piano/internal/assets"
	"piano/internal/market"
	"piano/internal/migrations/schema"
	"piano/internal/platform"
	"piano/internal/platform/objectstore"
)

type app struct {
	db           *sql.DB
	store        *objectstore.Storage
	server       *market.Server
	images       *assets.Service
	secret       string
	alertAfter   time.Duration
	observations httpStats
}

// Serve returns as soon as Shutdown closes the listener. Keep the database
// and process alive until active requests have finished or grace has elapsed.
func serveHTTP(ctx context.Context, srv *http.Server, listener net.Listener, grace time.Duration) error {
	stopped := make(chan error, 1)
	go func() { stopped <- srv.Serve(listener) }()
	select {
	case err := <-stopped:
		return err
	case <-ctx.Done():
	}

	end, cancel := context.WithTimeout(context.Background(), grace)
	defer cancel()
	if err := srv.Shutdown(end); err != nil {
		_ = srv.Close()
		return fmt.Errorf("завершение активных HTTP-запросов: %w", err)
	}
	if err := <-stopped; !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

func run(ctx context.Context) error {
	cfg, err := loadConfig(os.Getenv("APP_ENV"), os.Getenv("SIM_SECRET"))
	if err != nil {
		return err
	}
	db, err := platform.OpenDB()
	if err != nil {
		return err
	}
	defer db.Close()
	initCtx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	if err = schema.Check(initCtx, db); err != nil {
		return err
	}
	if cfg.simulationKey == "" {
		var seeded bool
		if err := db.QueryRowContext(initCtx, "SELECT EXISTS(SELECT FROM users WHERE seeded)").Scan(&seeded); err != nil {
			return err
		}
		if seeded {
			return errors.New("refusing production startup with demo accounts")
		}
	}
	store, err := objectstore.Connect(initCtx, false)
	if err != nil {
		return err
	}
	cancel()
	a := &app{db: db, store: store, server: market.New(db, store, cfg.simulationKey), images: assets.New(db, store), secret: cfg.downloadKey, alertAfter: cfg.alertAfter}
	monitor, stop := context.WithCancel(ctx)
	stopped := make(chan struct{})
	defer func() { stop(); <-stopped }()
	go func() { defer close(stopped); a.watchOrders(monitor) }()
	srv := &http.Server{Addr: cfg.address, Handler: a.observations.observe(a.routes()), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 45 * time.Second, WriteTimeout: 90 * time.Second, IdleTimeout: 60 * time.Second}
	listener, err := net.Listen("tcp", srv.Addr)
	if err != nil {
		return err
	}
	if file := os.Getenv("PIANO_LISTEN_FILE"); file != "" {
		if err := writeAddress(file, listener.Addr().String()); err != nil {
			listener.Close()
			return err
		}
	}
	log.Printf("Pianoforma · http://%s · simulation=%t", listener.Addr(), a.server.SimulationEnabled())
	return serveHTTP(ctx, srv, listener, 8*time.Second)
}

// Publish the bound address to a local supervisor without guessing a port.
func writeAddress(file, addr string) error {
	f, err := os.OpenFile(file, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	if _, err = f.WriteString(addr + "\n"); err != nil {
		f.Close()
		return err
	}
	return f.Close()
}

func main() {
	ctx, cancel := platform.SignalContext()
	defer cancel()
	if err := run(ctx); err != nil && !errors.Is(err, context.Canceled) {
		log.Fatal(err)
	}
}
