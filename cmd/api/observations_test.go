//go:build !integration

package main

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

func TestRequestMetricsConcurrent(t *testing.T) {
	t.Parallel()
	var observations httpStats
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/media/{id}", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(503) })
	handler := observations.observe(mux)
	var group sync.WaitGroup
	for i := range 10 {
		group.Add(1)
		go func() {
			defer group.Done()
			w := httptest.NewRecorder()
			handler.ServeHTTP(w, httptest.NewRequest("GET", fmt.Sprintf("/api/media/private-%d?sig=secret", i), nil))
			if w.Code != 503 || w.Header().Get("X-Request-ID") == "" {
				t.Error("missing status or correlation ID")
			}
		}()
	}
	group.Wait()
	handler.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("GET", "/live", nil))
	var out strings.Builder
	observations.write(&out)
	for _, want := range []string{"piano_http_duration_seconds_count 10\n", "piano_http_failures_total 10\n", "{le=\"+Inf\"} 10\n"} {
		if !strings.Contains(out.String(), want) {
			t.Errorf("missing %s", want)
		}
	}
	if strings.Contains(out.String(), "private") || strings.Contains(out.String(), "secret") {
		t.Fatal("unbounded labels include user input")
	}
}
