//go:build !integration

package market

import (
	"slices"
	"testing"

	"piano/internal/testseed"
)

func TestDemoGenres(t *testing.T) {
	t.Parallel()
	seed := testseed.Editions(t)
	for _, piece := range append(seed.Originals, seed.Classics...) {
		number := piece.Number
		tags := metadata(t).Tags(number)
		if _, err := publicationGenres(tags); err != nil || len(tags) < 2 {
			t.Errorf("piece %d: invalid tags %v (%v)", number, tags, err)
		}
		if slices.Contains(tags, "classical") != (number >= 13) {
			t.Errorf("piece %d: wrong classical collection membership", number)
		}
	}
	for number, tag := range map[int]string{2: "minimalism", 4: "waltz", 18: "horror", 22: "ragtime", 33: "study", 36: "sonata", 56: "prelude", 76: "dance"} {
		if !slices.Contains(metadata(t).Tags(number), tag) {
			t.Errorf("piece %d: missing %s", number, tag)
		}
	}
}

func TestPublicationGenres(t *testing.T) {
	t.Parallel()
	for _, tags := range [][]string{
		{"unknown"}, {"waltz", "waltz"}, {"calm", ""}, {"waltz,dance"},
		{"waltz", "dance", "lyrical", "calm", "classical", "bright"},
	} {
		if _, err := publicationGenres(tags); err == nil {
			t.Errorf("accepted tags %q", tags)
		}
	}
	if tags, err := publicationGenres(nil); err != nil || tags != nil {
		t.Fatal("omitting tags would clear the selection")
	}
	if tags, err := publicationGenres([]string{""}); err != nil || tags == nil || len(tags) != 0 {
		t.Fatal("explicit empty field did not clear the selection")
	}
}
