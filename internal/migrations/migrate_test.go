//go:build !integration

package migrations

import (
	"crypto/sha256"
	"fmt"
	"testing"
	"testing/fstest"

	"piano/internal/migrations/schema"
)

func TestEmbeddedSequence(t *testing.T) {
	t.Parallel()
	all, err := load(scripts)
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != schema.Current || all[schema.ImportVersion].name != "004_validate_covers.sql" {
		t.Fatalf("import boundary is out of sync")
	}
	for i, m := range all {
		body, err := scripts.ReadFile("sql/" + m.name)
		if err != nil || m.version != i+1 || len(body) == 0 || m.checksum != fmt.Sprintf("%x", sha256.Sum256(body)) {
			t.Errorf("invalid script %s: %v", m.name, err)
		}
	}
}

func TestRejectInvalidSequence(t *testing.T) {
	t.Parallel()
	for _, names := range [][]string{
		{"001_market.sql", "002_images.sql", "003_editorial.sql"},
		{"001_market.sql", "002_images.sql", "004_editorial.sql", "005_validate.sql"},
		{"001_market.sql", "002_images.sql", "002_editorial.sql", "003_validate.sql"},
		{"001_market.sql", "002-images.sql", "003_editorial.sql", "004_validate.sql"},
	} {
		files := fstest.MapFS{}
		for _, name := range names {
			files["sql/"+name] = &fstest.MapFile{Data: []byte("SELECT 1;")}
		}
		if _, err := load(files); err == nil {
			t.Errorf("invalid script list accepted: %v", names)
		}
	}
}
