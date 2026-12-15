//go:build !integration

package objectstore

import (
	"strings"
	"testing"
)

func TestDeleteUploadRejectsForeignKeys(t *testing.T) {
	t.Parallel()
	id := strings.Repeat("a", 48)
	prefix := "uploads/" + id
	for _, path := range []string{
		"", id, "assets/" + id, "demo/" + id, "uploads/", prefix + "/score.pdf",
		prefix[:len(prefix)-1], prefix + "0", "uploads/../" + id, "uploads/" + strings.Repeat("g", 48),
	} {
		if err := (&Storage{}).DeleteUpload(t.Context(), path); err == nil {
			t.Errorf("unexpectedly accepted %q", path)
		}
	}
}
