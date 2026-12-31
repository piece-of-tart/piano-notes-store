//go:build integration

package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"testing"
	"time"
)

func TestShutdownDuringUpload(t *testing.T) {
	for _, tc := range []struct {
		name   string
		grace  time.Duration
		expire bool
	}{
		{"finish active request", 5 * time.Second, false},
		{"force close after deadline", 50 * time.Millisecond, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ln, err := net.Listen("tcp", "127.0.0.1:0")
			if err != nil {
				t.Fatal(err)
			}
			started, draining := make(chan struct{}), make(chan struct{})
			srv := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				close(started)
				data, err := io.ReadAll(r.Body)
				if err != nil || string(data) != "PDF and MIDI" {
					w.WriteHeader(http.StatusBadRequest)
					return
				}
				w.WriteHeader(http.StatusCreated)
			})}
			defer srv.Close()
			srv.RegisterOnShutdown(func() { close(draining) })
			ctx, stop := context.WithCancel(t.Context())
			defer stop()
			exited := make(chan error, 1)
			go func() { exited <- serveHTTP(ctx, srv, ln, tc.grace) }()

			body, upload := io.Pipe()
			defer upload.Close()
			response := make(chan error, 1)
			go func() {
				client := &http.Client{Timeout: 5 * time.Second}
				res, err := client.Post("http://"+ln.Addr().String()+"/upload", "application/octet-stream", body)
				if err == nil {
					res.Body.Close()
					if res.StatusCode != http.StatusCreated {
						err = fmt.Errorf("upload status %d", res.StatusCode)
					}
				}
				response <- err
			}()
			if _, err := io.WriteString(upload, "PDF"); err != nil {
				t.Fatal(err)
			}
			select {
			case <-started:
			case err := <-response:
				t.Fatalf("premature upload response: %v", err)
			}
			stop()
			<-draining
			if tc.expire {
				if err := <-exited; !errors.Is(err, context.DeadlineExceeded) {
					t.Fatalf("expected shutdown timeout, got %v", err)
				}
				upload.Close()
				if err := <-response; err == nil {
					t.Fatal("incomplete upload reported as successful")
				}
				return
			}
			select {
			case err := <-exited:
				t.Fatalf("server exited during upload: %v", err)
			case <-time.After(100 * time.Millisecond):
			}
			if _, err := io.WriteString(upload, " and MIDI"); err != nil {
				t.Fatal(err)
			}
			upload.Close()
			if err := <-response; err != nil {
				t.Fatal(err)
			}
			if err := <-exited; err != nil {
				t.Fatal(err)
			}
		})
	}
}
