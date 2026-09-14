package main

import (
	"encoding/json"
	"log"
	"net/http"
	"os"
	"time"
)

type edition struct {
	ID      int    `json:"id"`
	Title   string `json:"title"`
	Seconds int    `json:"seconds"`
}

func editions(w http.ResponseWriter, _ *http.Request) {
	rows := []edition{{1, "Прелюдия", 120}, {2, "Этюд", 75}}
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
	mux.HandleFunc("GET /api/editions", editions)
	srv := &http.Server{Addr: addr, Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	log.Printf("catalog listening on %s", addr)
	log.Fatal(srv.ListenAndServe())
}
