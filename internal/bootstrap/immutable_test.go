//go:build !integration

package bootstrap

import (
	"context"
	"errors"
	"piano/internal/media"
	"testing"
)

type testObjects map[string]string

func (o testObjects) Get(_ context.Context, key string) ([]byte, error) {
	v, ok := o[key]
	if !ok {
		return nil, errors.New("object unavailable")
	}
	return []byte(v), nil
}
func TestVerifyOriginals(t *testing.T) {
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
			data := testObjects{"existing/score.pdf": tc.pdf}
			if tc.midi != "" {
				data["existing/score.mid"] = tc.midi
			}
			if err := verifyOriginals(t.Context(), data, "existing", edition); (err == nil) != tc.ok {
				t.Fatalf("unexpected verification result: %v", err)
			}
		})
	}
}
