//go:build !integration

package media

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLoadEditionsRejectsIncompleteSeed(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name, manifest, problem string
	}{
		{"empty", "[]", "empty catalog"},
		{"malformed", "[", "catalog.json"},
		{"missing price", `[{"number":1,"title":"Test","composer":"Author","level":2}]`, "price"},
		{"invalid level", `[{"number":1,"title":"Test","composer":"Author","level":4,"price":100}]`, "metadata"},
		{"missing pdf", `[{"number":1,"title":"Test","composer":"Author","level":2,"price":100}]`, "01.pdf"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			root := t.TempDir()
			dir := filepath.Join(root, "scores")
			if err := os.Mkdir(dir, 0o700); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(filepath.Join(dir, "catalog.json"), []byte(tc.manifest), 0o600); err != nil {
				t.Fatal(err)
			}
			paid, free, versions, err := LoadEditions(root)
			if err == nil || !strings.Contains(err.Error(), tc.problem) {
				t.Fatalf("want error mentioning %q, got %v", tc.problem, err)
			}
			if paid != nil || free != nil || versions != nil {
				t.Fatal("returned a partial catalog")
			}
		})
	}
}
