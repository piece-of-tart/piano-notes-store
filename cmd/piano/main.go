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
	"os/signal"
	"syscall"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
	"piano/internal/market"
	"piano/internal/platform"
)

type app struct {
	db         *sql.DB
	store      *platform.Storage
	server     *market.Server
	secret     string
	alertAfter time.Duration
}

func openDB() (*sql.DB, error) {
	db, err := sql.Open("pgx", platform.Env("DATABASE_URL", "postgres://piano:piano-local@127.0.0.1:54461/piano?sslmode=disable"))
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(15)
	db.SetConnMaxLifetime(30 * time.Minute)
	return db, nil
}

func connect(ctx context.Context) (*app, error) {
	db, err := openDB()
	if err != nil {
		return nil, err
	}
	for attempt := 0; attempt < 30; attempt++ {
		start, cancel := context.WithTimeout(ctx, 4*time.Second)
		err = db.PingContext(start)
		var store *platform.Storage
		if err == nil {
			store, err = platform.Connect(start)
		}
		cancel()
		if err == nil {
			secret := platform.Env("SIM_SECRET", "local-demo-simulator-secret")
			srv := market.New(db, store, secret)
			if err = srv.Migrate(ctx); err != nil {
				db.Close()
				return nil, err
			}
			return &app{db: db, store: store, server: srv, secret: secret}, nil
		}
		if attempt == 0 {
			log.Print("Ожидание PostgreSQL и S3…")
		}
		select {
		case <-ctx.Done():
			db.Close()
			return nil, ctx.Err()
		case <-time.After(time.Second):
		}
	}
	db.Close()
	return nil, err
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

func run(ctx context.Context, args []string) error {
	if args[0] == "sales" || args[0] == "reconcile" {
		db, err := openDB()
		if err != nil {
			return err
		}
		defer db.Close()
		return operate(ctx, db, args, os.Stdin, os.Stdout)
	}
	a, err := connect(ctx)
	if err != nil {
		return fmt.Errorf("подключение к стенду: %w", err)
	}
	defer a.db.Close()
	switch args[0] {
	case "cleanup-test":
		if len(args) != 2 {
			return errors.New("test bucket required")
		}
		return a.store.CleanupTest(ctx, args[1])
	case "grant":
		if len(args) != 3 {
			return errors.New("grant <email> <buyer|seller|moderator>")
		}
		return a.server.Grant(ctx, args[1], args[2])
	case "seed":
		return a.seed(ctx)
	case "worker":
		return a.worker(ctx)
	case "serve":
		a.alertAfter, err = pendingThreshold()
		if err != nil {
			return err
		}
		monitor, stop := context.WithCancel(ctx)
		defer stop()
		go a.watchOrders(monitor)
		srv := &http.Server{Addr: platform.Env("LISTEN", "127.0.0.1:8080"), Handler: a.routes(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 45 * time.Second, WriteTimeout: 90 * time.Second, IdleTimeout: 60 * time.Second}
		listener, err := net.Listen("tcp", srv.Addr)
		if err != nil {
			return err
		}
		log.Printf("Pianoforma · тестовая оплата · http://%s", listener.Addr())
		return serveHTTP(ctx, srv, listener, 8*time.Second)
	default:
		return errors.New("piano serve | worker | seed | grant | sales | reconcile")
	}
}
func main() {
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()
	args := os.Args[1:]
	if len(args) == 0 {
		args = []string{"serve"}
	}
	if err := run(ctx, args); err != nil && !errors.Is(err, context.Canceled) {
		log.Fatal(err)
	}
}
