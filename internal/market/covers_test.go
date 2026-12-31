//go:build !integration

package market

import (
	"net/http"
	"net/url"
	"strconv"
	"testing"

	"piano/internal/testseed"
)

func TestCoverSelection(t *testing.T) {
	t.Parallel()
	form := url.Values{
		"title": {"Study"}, "composer": {"Tutor"}, "level": {"1"},
		"price": {"100"}, "rights": {"true"},
	}
	for _, cover := range []int{-1, 0, 1, 36, 37, 1001} {
		form.Set("cover", strconv.Itoa(cover))
		got, err := scoreFields(&http.Request{PostForm: form})
		if cover <= 0 {
			if err == nil {
				t.Errorf("accepted cover %d", cover)
			}
		} else if err != nil || got.Cover != cover {
			t.Errorf("cover %d: got %d, %v", cover, got.Cover, err)
		}
	}
}

func TestDemoCovers(t *testing.T) {
	t.Parallel()
	// Reconstruct the catalogue before the composer pages. Every original
	// print stays in place except repeats by a composer or on a gallery page.
	var previous [120]int
	work := make(map[string]int)
	for n := 1; n < len(previous); n++ {
		previous[n] = (n-1)%12 + 1
	}
	seed := testseed.Editions(t)
	for _, edition := range append(seed.Originals, seed.Classics...) {
		work[DemoScoreID(edition.Number)] = edition.Number
	}
	for i, number := range []int{21, 74, 49, 26, 34, 62, 59, 40, 17, 58, 86, 19} {
		previous[number] = 13 + i
	}
	for _, edition := range seed.Arrangements {
		work[DemoScoreID(edition.Number)] = edition.Base
	}
	repeated := make(map[int]bool)
	for composer, ids := range seedComposerEditions(t) {
		before, after := make(map[int]int), make(map[int]int)
		for _, id := range ids {
			n := work[id]
			if n == 0 {
				t.Fatalf("unknown edition %s for %s", id, composer)
			}
			cover := metadata(t).Cover(n)
			if other := after[cover]; other != 0 && other != n {
				t.Errorf("%s: works %d and %d both use print %d", composer, other, n, cover)
			}
			after[cover] = n
			if n >= len(previous) {
				continue // A new release has no previous artwork to preserve.
			}
			old := previous[n]
			if first := before[old]; first != 0 && first != n {
				repeated[n] = true
			} else {
				before[old] = n
			}
		}
	}
	// The finale of the Pathétique shares a default page and the old
	// illustration with Burgmüller's La douce plainte.
	repeated[110] = true
	for n := 1; n < len(previous); n++ {
		got := metadata(t).Cover(n)
		if changed := got != previous[n]; got < 1 || got > 36 || changed != repeated[n] {
			t.Errorf("demo %d: cover %d, previous %d, repeated %t", n, got, previous[n], repeated[n])
		}
	}
}

func TestDemoCoversOnCatalogPages(t *testing.T) {
	t.Parallel()
	if got := metadata(t).Cover(194); got != 25 {
		t.Errorf("demo 194: got cover %d, want 25", got)
	}
	// With the initial twelve paid scores on their own page, both default
	// and free-only views show the same groups of twelve classical works.
	var seen map[int]int
	for i, piece := range testseed.Editions(t).Classics {
		if i%12 == 0 {
			seen = make(map[int]int)
		}
		cover := metadata(t).Cover(piece.Number)
		if cover < 1 || cover > 36 {
			t.Errorf("catalogue work %d has invalid cover %d", piece.Number, cover)
		}
		if first := seen[cover]; first != 0 {
			t.Errorf("catalogue works %d and %d both use print %d", first, piece.Number, cover)
		}
		seen[cover] = piece.Number
	}
}
