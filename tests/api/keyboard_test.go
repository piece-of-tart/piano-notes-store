//go:build integration

package api_test

import (
	"slices"
	"strings"
	"testing"

	"piano/contracts"
	"piano/internal/testseed"
)

// Keep the comparison about the very same editions as their individual pages.
// In particular, a 61-key instrument ending at C7 lacks the B1 in Grieg's
// middle version even though its total span is shorter than 61 keys.
func TestInstrumentSelection(t *testing.T) {
	guest := browser(t)
	id := demoID
	piece := request[contracts.Score](t, guest, "/api/scores/"+id(18), nil)
	if len(piece.Arrangements) != 3 {
		t.Fatalf("got %d versions of Grieg", len(piece.Arrangements))
	}
	for i, n := range []int{102, 103, 18} {
		edition := request[contracts.Score](t, guest, "/api/scores/"+id(n), nil)
		choice := piece.Arrangements[i]
		if choice.ID != edition.ID || choice.Pages != edition.Pages || choice.DurationMs != edition.DurationMs ||
			choice.Keyboard == nil || edition.Keyboard == nil || *choice.Keyboard != *edition.Keyboard {
			t.Fatalf("edition %d does not match the comparison: %+v", n, choice)
		}
	}
	for _, tc := range []struct {
		query string
		want  []int
	}{
		{"keys=0-127", []int{18}},
		{"keys=23-99", []int{18}},
		{"keys=36-96", []int{102}},
		{"keys=36-96&level=2", nil},
		{"keys=35-85&level=2", []int{103}},
		{"keys=35-84&level=2", nil},
		{"keys=46-72", nil},
		{"keys=45-72&arranged=true&genre=horror", []int{102}},
		{"keys=36-96&ids=" + id(18) + "," + id(103), nil},
		{"keys=28-103&ids=" + id(103) + "," + id(18) + "," + id(102) + "&sort=selection", []int{103, 102}},
	} {
		result := request[catalog](t, guest, "/api/scores?q=Mountain+King&"+tc.query, nil)
		if result.Total != len(tc.want) || len(result.Items) != len(tc.want) {
			t.Errorf("%s matched %d, want %d", tc.query, result.Total, len(tc.want))
			continue
		}
		for i, n := range tc.want {
			if result.Items[i].ID != id(n) {
				t.Errorf("%s returned %s instead of %s", tc.query, result.Items[i].ID, id(n))
			}
		}
	}
	for _, invalid := range []string{"", "21", "36-36", "96-36", "-1-96", "21-128", "36+96", "20-80&keys=21-108"} {
		guest.check(t, "/api/scores?keys="+invalid, nil, 400)
	}
}

// Check every source edition independently of family grouping and of any
// works published by other integration tests. Catalogue numbers can have gaps.
func TestDemoKeyboardCoverage(t *testing.T) {
	guest := browser(t)
	seed := testseed.Editions(t)
	editions := append(seed.Originals, seed.Classics...)
	editions = append(editions, seed.Arrangements...)
	seen := map[int]bool{}
	originalCoverage := 0
	for batch := range slices.Chunk(editions, 100) {
		var ids []string
		for _, d := range batch {
			if d.Number < 1 || seen[d.Number] {
				t.Fatalf("invalid or repeated catalogue number %d", d.Number)
			}
			seen[d.Number] = true
			ids = append(ids, demoID(d.Number))
		}
		check := func(keys string, want []string) []contracts.Score {
			t.Helper()
			path := "/api/scores?limit=100&sort=selection&ids=" + strings.Join(ids, ",") + "&keys=" + keys
			data := request[catalog](t, guest, path, nil)
			if data.Total != len(want) || len(data.Items) != len(want) {
				t.Fatalf("%s: got %d of %d editions, want %d", keys, len(data.Items), data.Total, len(want))
			}
			for i, score := range data.Items {
				if score.ID != want[i] {
					t.Fatalf("%s: got %s instead of %s", keys, score.ID, want[i])
				}
			}
			return data.Items
		}
		var within []string
		for i, score := range check("21-108", ids) {
			k := score.Keyboard
			if k == nil || k.Low < 21 || k.High > 108 || k.High < k.Low {
				t.Fatalf("invalid range for %s: %+v", score.ID, k)
			}
			if k.Low >= 36 && k.High <= 96 {
				within = append(within, score.ID)
				if batch[i].Number <= 105 {
					originalCoverage++
				}
			}
		}
		check("36-96", within)
	}
	for n := 1; n <= 105; n++ {
		if !seen[n] {
			t.Fatalf("missing original edition %d", n)
		}
	}
	if originalCoverage != 66 {
		t.Fatalf("expected 66 of the first 105 editions within C2–C7, got %d", originalCoverage)
	}
}
