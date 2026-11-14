package main

import (
	"cmp"
	"context"
	"encoding/json"
	"log"
	"net/http"
	"os"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type edition struct {
	ID      int    `json:"id"`
	Title   string `json:"title"`
	Seconds int    `json:"seconds"`
}

type lookup func(context.Context) ([]edition, error)

func (lookup lookup) editions(w http.ResponseWriter, req *http.Request) {
	ctx, cancel := context.WithTimeout(req.Context(), 3*time.Second)
	defer cancel()
	rows, err := lookup(ctx)
	if err != nil {
		http.Error(w, "catalog unavailable", http.StatusServiceUnavailable)
		return
	}
	if req.URL.Query().Get("sort") == "duration" {
		slices.SortStableFunc(rows, func(a, b edition) int { return cmp.Compare(a.Seconds, b.Seconds) })
	}
	w.Header().Set("Content-Type", "application/json")
	if err := json.NewEncoder(w).Encode(rows); err != nil {
		log.Printf("catalog response: %v", err)
	}
}

func main() {
	addr := os.Getenv("LISTEN")
	if addr == "" {
		addr = ":8080"
	}
	mux := http.NewServeMux()
	pool, err := pgxpool.New(context.Background(), os.Getenv("DATABASE_URL"))
	if err != nil {
		log.Fatal("invalid catalog database configuration")
	}
	defer pool.Close()
	var catalog lookup = func(ctx context.Context) ([]edition, error) {
		rows, err := pool.Query(ctx, "SELECT id,title,seconds FROM editions ORDER BY id")
		if err != nil {
			return nil, err
		}
		return pgx.CollectRows(rows, pgx.RowToStructByPos[edition])
	}
	mux.HandleFunc("GET /api/editions", catalog.editions)
	srv := &http.Server{Addr: addr, Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	log.Printf("catalog listening on %s", addr)
	log.Fatal(srv.ListenAndServe())
}
