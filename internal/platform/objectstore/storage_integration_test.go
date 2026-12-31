//go:build integration

package objectstore

import (
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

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
	client, err := minio.New(strings.TrimPrefix(server.URL, "http://"), &minio.Options{
		Creds:  credentials.NewStaticV4("test", "dummy", ""),
		Region: "us-east-1", BucketLookup: minio.BucketLookupPath,
	})
	if err != nil {
		t.Fatal(err)
	}
	s := Storage{client: client, bucket: "scores"}
	prefix := "uploads/" + strings.Repeat("a3", 24)
	if err = s.DeleteUpload(t.Context(), prefix); err != nil {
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
