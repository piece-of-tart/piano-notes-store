// Package testseed shares the read-only seed fixtures between market and API tests.
package testseed

import (
	"slices"
	"sync"
	"testing"

	"piano/internal/media"
)

type Catalog struct {
	Originals, Classics, Arrangements []media.Demo
}

var load = sync.OnceValues(func() (Catalog, error) {
	paid, free, versions, err := media.LoadEditions("../../seed/editions")
	return Catalog{paid, free, versions}, err
})

// Editions copies the metadata so tests can combine and reorder the slices.
// The large PDF and MIDI byte slices are shared and must be treated as immutable.
func Editions(t testing.TB) Catalog {
	t.Helper()
	catalog, err := load()
	if err != nil {
		t.Fatal(err)
	}
	return Catalog{
		Originals:    slices.Clone(catalog.Originals),
		Classics:     slices.Clone(catalog.Classics),
		Arrangements: slices.Clone(catalog.Arrangements),
	}
}
