package main

import (
	"encoding/json"
	"net/http/httptest"
	"testing"
)

func TestCatalog(t *testing.T) {
	t.Parallel()
	w := httptest.NewRecorder()
	editions(w, httptest.NewRequest("GET", "/api/editions", nil))
	var rows []edition
	if err := json.Unmarshal(w.Body.Bytes(), &rows); err != nil {
		t.Fatal(err)
	}
	if w.Code != 200 || len(rows) != 2 || rows[0].ID != 1 || rows[1].ID != 2 {
		t.Fatalf("unexpected catalog: %d %v", w.Code, rows)
	}
}
