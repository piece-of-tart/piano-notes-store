//go:build integration

package objectstore

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

func TestCheckObjectUsesOnlyMetadata(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodHead {
			t.Errorf("unexpected %s for %s", r.Method, r.URL.Path)
		}
		w.Header().Set("Last-Modified", "Mon, 02 Jan 2006 15:04:05 GMT")
		switch r.URL.Path {
		case "/scores/old/full.json":
			w.Header().Set("Content-Length", "101")
		case "/scores/old/empty":
			w.Header().Set("Content-Length", "0")
		case "/scores/old/large":
			w.Header().Set("Content-Length", strconv.Itoa(maxObjectBytes+1))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer server.Close()
	s := testStorage(t, server.URL)
	for _, key := range []string{"full.json", "empty", "large", "missing"} {
		err := s.CheckObject(t.Context(), "old/"+key)
		if (err == nil) != (key == "full.json") {
			t.Fatalf("check %s: %v", key, err)
		}
	}
}

func testStorage(t *testing.T, url string) *Storage {
	t.Helper()
	client, err := minio.New(strings.TrimPrefix(url, "http://"), &minio.Options{
		Creds:  credentials.NewStaticV4("test", "dummy", ""),
		Region: "us-east-1", BucketLookup: minio.BucketLookupPath,
	})
	if err != nil {
		t.Fatal(err)
	}
	return &Storage{client: client, bucket: "scores"}
}

func TestDeleteUploadRemovesOnlyEditionFiles(t *testing.T) {
	var mu sync.Mutex
	var requests []string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		requests = append(requests, r.Method+" "+r.URL.Path)
		w.WriteHeader(http.StatusNoContent)
	}))
	defer server.Close()
	s := testStorage(t, server.URL)
	prefix := "uploads/" + strings.Repeat("a3", 24)
	if err := s.DeleteUpload(t.Context(), prefix); err != nil {
		t.Fatal(err)
	}
	path := "DELETE /scores/" + prefix + "/"
	want := []string{path + "full.json", path + "preview.json", path + "preview.png", path + "score.mid", path + "score.pdf"}
	mu.Lock()
	defer mu.Unlock()
	slices.Sort(requests)
	if !slices.Equal(requests, want) {
		t.Fatalf("unexpected object requests: %q", requests)
	}
}
