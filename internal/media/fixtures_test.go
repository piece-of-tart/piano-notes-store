package media

import (
	"os"
	"slices"
	"sync"
	"testing"
)

func fixture(t testing.TB, name string) []byte {
	t.Helper()
	data, err := os.ReadFile("../../tests/fixtures/" + name)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

const demoRoot = "../../seed/editions"

var (
	Demos        = fixtureSet("scores")
	Classics     = fixtureSet("classical")
	Arrangements = fixtureSet("arrangements")
)

// Parse each manifest once across parallel tests. File contents are read-only.
func fixtureSet(dir string) func(testing.TB) []Demo {
	load := sync.OnceValues(func() ([]Demo, error) { return loadScores(demoRoot, dir) })
	return func(t testing.TB) []Demo {
		t.Helper()
		pieces, err := load()
		if err != nil {
			t.Fatal(err)
		}
		return slices.Clone(pieces)
	}
}
