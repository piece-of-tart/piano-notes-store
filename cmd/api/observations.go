package main

import (
	"crypto/rand"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"sync/atomic"
	"time"
)

// Use bounded labels. Paths, accounts, cookies and signed query strings
// never enter either telemetry channel.
var thresholds = [...]time.Duration{10 * time.Millisecond, 50 * time.Millisecond, 100 * time.Millisecond, 500 * time.Millisecond, time.Second, 5 * time.Second, 30 * time.Second}

type httpStats struct {
	buckets  [len(thresholds) + 1]atomic.Uint64
	elapsed  atomic.Uint64
	failures atomic.Uint64
}

type response struct {
	http.ResponseWriter
	code int
}

func (r *response) Unwrap() http.ResponseWriter { return r.ResponseWriter }
func (r *response) WriteHeader(code int) {
	if r.code != 0 {
		return
	}
	r.code = code
	r.ResponseWriter.WriteHeader(code)
}
func (r *response) Write(b []byte) (int, error) {
	if r.code == 0 {
		r.WriteHeader(http.StatusOK)
	}
	return r.ResponseWriter.Write(b)
}

func (s *httpStats) observe(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/live" || r.URL.Path == "/ready" || r.URL.Path == "/metrics" {
			next.ServeHTTP(w, r)
			return
		}
		start := time.Now()
		id := rand.Text()
		w.Header().Set("X-Request-ID", id)
		out := &response{ResponseWriter: w}
		next.ServeHTTP(out, r)
		d := time.Since(start)
		bucket := 0
		for bucket < len(thresholds) && d > thresholds[bucket] {
			bucket++
		}
		s.buckets[bucket].Add(1)
		s.elapsed.Add(uint64(d))
		if out.code == 0 {
			out.code = http.StatusOK
		}
		if out.code >= 500 {
			s.failures.Add(1)
		}
		slog.Info("http", "request_id", id, "route", r.Pattern, "status", out.code, "duration_ms", d.Milliseconds())
	})
}

func (s *httpStats) write(w io.Writer) {
	fmt.Fprintln(w, "# TYPE piano_http_duration_seconds histogram")
	var n uint64
	for i, d := range thresholds {
		n += s.buckets[i].Load()
		fmt.Fprintf(w, "piano_http_duration_seconds_bucket{le=\"%g\"} %d\n", d.Seconds(), n)
	}
	n += s.buckets[len(thresholds)].Load()
	fmt.Fprintf(w, "piano_http_duration_seconds_bucket{le=\"+Inf\"} %d\npiano_http_duration_seconds_count %d\npiano_http_duration_seconds_sum %g\npiano_http_failures_total %d\n", n, n, float64(s.elapsed.Load())/1e9, s.failures.Load())
}
