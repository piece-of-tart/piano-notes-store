//go:build !integration

package bootstrap

import (
	"context"
	"errors"
	"os"
	"strings"
	"testing"

	"piano/internal/media"
)

type testObjects map[string]string

func (o testObjects) Get(_ context.Context, key string) ([]byte, error) {
	v, ok := o[key]
	if !ok {
		return nil, errors.New("object unavailable")
	}
	return []byte(v), nil
}

func (o testObjects) CheckObject(_ context.Context, key string) error {
	if _, ok := o[key]; !ok {
		return os.ErrNotExist
	}
	return nil
}

func TestVerifyEdition(t *testing.T) {
	t.Parallel()
	edition := media.Demo{PDF: []byte("pdf"), MIDI: []byte("midi")}
	for _, tc := range []struct {
		name, pdf, midi string
		ok              bool
	}{
		{"unchanged", "pdf", "midi", true}, {"changed score", "revision", "midi", false}, {"changed track", "pdf", "revision", false}, {"missing object", "pdf", "", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			data := testObjects{
				"existing/score.pdf": tc.pdf, "existing/full.json": "recording",
				"existing/preview.json": "track", "existing/preview.png": "image",
			}
			if tc.midi != "" {
				data["existing/score.mid"] = tc.midi
			}
			if err := verifyEdition(t.Context(), data, "existing", edition); (err == nil) != tc.ok {
				t.Fatalf("unexpected verification result: %v", err)
			}
		})
	}
}

func TestVerifyEditionRequiresAllRenditions(t *testing.T) {
	t.Parallel()
	for _, file := range []string{"full.json", "preview.json", "preview.png"} {
		t.Run(file, func(t *testing.T) {
			t.Parallel()
			edition := media.Demo{Number: 1, PDF: []byte("pdf"), MIDI: []byte("midi")}
			data := testObjects{
				"old/score.pdf": "pdf", "old/score.mid": "midi", "old/full.json": "recording",
				"old/preview.json": "track", "old/preview.png": "image",
			}
			delete(data, "old/"+file)
			err := verifyEdition(t.Context(), data, "old", edition)
			if !errors.Is(err, os.ErrNotExist) || !strings.Contains(err.Error(), file) {
				t.Fatalf("missing %s: %v", file, err)
			}
		})
	}
}
