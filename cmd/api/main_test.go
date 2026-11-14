package main

import (
	"context"
	"encoding/json"
	"errors"
	"net/http/httptest"
	"testing"
)

func TestCatalog(t *testing.T) {
	t.Parallel()
	w := httptest.NewRecorder()
	var catalog lookup = func(context.Context) ([]edition, error) {
		return []edition{{1, "Прелюдия", 120}, {2, "Этюд", 75}}, nil
	}
	catalog.editions(w, httptest.NewRequest("GET", "/api/editions", nil))
	var rows []edition
	if err := json.Unmarshal(w.Body.Bytes(), &rows); err != nil {
		t.Fatal(err)
	}
	if w.Code != 200 || len(rows) != 2 || rows[0].ID != 1 || rows[1].ID != 2 {
		t.Fatalf("unexpected catalog: %d %v", w.Code, rows)
	}
}

func TestDatabaseUnavailable(t *testing.T) {
	t.Parallel()
	var catalog lookup = func(context.Context) ([]edition, error) { return nil, errors.New("connection failed") }
	w := httptest.NewRecorder()
	catalog.editions(w, httptest.NewRequest("GET", "/api/editions", nil))
	if w.Code != 503 {
		t.Fatalf("status = %d", w.Code)
	}
}

func TestDurationOrder(t *testing.T) {
	t.Parallel()
	var catalog lookup = func(context.Context) ([]edition, error) {
		return []edition{{1, "Прелюдия", 120}, {2, "Этюд", 75}, {3, "Вальс", 75}}, nil
	}
	w := httptest.NewRecorder()
	catalog.editions(w, httptest.NewRequest("GET", "/api/editions?sort=duration", nil))
	var rows []edition
	if err := json.Unmarshal(w.Body.Bytes(), &rows); err != nil {
		t.Fatal(err)
	}
	if len(rows) != 3 || rows[0].ID != 2 || rows[1].ID != 3 || rows[2].ID != 1 {
		t.Fatalf("unexpected order: %v", rows)
	}
}
