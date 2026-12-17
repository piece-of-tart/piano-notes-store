//go:build !integration

package market

import (
	"maps"
	"testing"
)

func TestChooseMoods(t *testing.T) {
	t.Parallel()
	// A greedy pick for the first two tags would force an avoidable repeat
	// for bright. Horror has only one choice and must still be represented.
	options := map[string][]string{
		"calm": {"a", "b"}, "lyrical": {"b", "c"}, "bright": {"a"}, "horror": {"a"},
	}
	want := map[string]string{"calm": "b", "lyrical": "c", "bright": "a", "horror": "a"}
	if got := chooseMoods(options); !maps.Equal(got, want) {
		t.Fatalf("mood assignments %v, want %v", got, want)
	}
}
