//go:build integration

package api_test

import (
	"fmt"
	"maps"
	"reflect"
	"slices"
	"strings"
	"testing"

	"piano/contracts"
	"piano/internal/media"
	"piano/internal/testseed"
)

type facetedCatalog struct {
	catalog
	GenreCounts map[string]int `json:"genreCounts"`
}

// Keep the facet and minuet cases on a fixed set of six Handel works.
// Petzold's calm minuet and the anonymous D-major musette test exclusions.
func handelSample() string {
	var ids []string
	for _, n := range []int{29, 44, 53, 77, 84, 125, 107, 126} {
		ids = append(ids, demoID(n))
	}
	return "&ids=" + strings.Join(ids, ",")
}

func classicalNumbers(classics []media.Demo, composer, title string) []int {
	var numbers []int
	for _, d := range classics {
		if slices.Contains(strings.Split(d.Composer, " и "), composer) && strings.Contains(d.Title, title) {
			numbers = append(numbers, d.Number)
		}
	}
	return numbers
}

func TestCatalogComposers(t *testing.T) {
	guest := browser(t)
	classics := testseed.Editions(t).Classics
	for _, tc := range []struct {
		query string
		want  []int
	}{
		{"beethoven", classicalNumbers(classics, "Людвиг ван Бетховен", "")},
		{"beethoven&level=1&q=WoO59", []int{101}},
		{"beethoven&level=1&q=WoO59&complete=true", nil},
		{"beethoven&genre=sonata&withGenre=dramatic", []int{109, 110, 121, 202, 206, 220, 222, 223, 224, 225, 227}},
		{"chopin&arranged=true&complete=true", []int{16}},
		{"chopin&arranged=true&level=1&complete=true", []int{128}},
		{"chopin&arranged=true&keys=36-84", []int{128}},
		{"chopin&genre=sonata&withGenre=horror", []int{122}},
		{"schumann&arranged=true&complete=true", []int{19, 34}},
		{"schumann&arranged=true&complete=true&level=1", []int{129, 130}},
		{"schumann&arranged=true&complete=true&level=2", []int{19, 34}},
		{"schumann&arranged=true&complete=true&level=3", nil},
		{"schumann&arranged=true&complete=true&keys=36-84", []int{34, 129}},
		{"schumann&arranged=true&complete=true&maxPages=1&maxDuration=60&level=1", []int{130}},
		{"grieg&arranged=true&level=2&complete=true", []int{103}},
		{"joplin", classicalNumbers(classics, "Скотт Джоплин", "")},
		{"hayden", classicalNumbers(classics, "Скотт Хейден", "")},
		{"haydn", classicalNumbers(classics, "Йозеф Гайдн", "")},
		{"bach&q=BWV+Anh.+118", nil},
		{"cpe-bach", []int{233}},
		{"bach&q=H.+288", nil},
		{"brahms&genre=waltz", []int{235}},
		{"bach&q=BWV+Anh.+113", nil},
		{"petzold&q=BWV+Anh.+116", nil},
		{"petzold&genre=dance", []int{106, 107}},
		{"handel", classicalNumbers(classics, "Георг Фридрих Гендель", "")},
		{"handel&genre=dance" + handelSample(), []int{44, 53, 77, 125}},
		{"czerny&genre=study", classicalNumbers(classics, "Карл Черни", "")},
		{"panov&genre=waltz&withGenre=lyrical", []int{4}},
		{"joplin&ids=" + demoID(117) + "," + demoID(105) + "," + demoID(22) + "," + demoID(18) + "&sort=selection", []int{117, 105, 22}},
	} {
		checkCatalogIDs(t, guest, "/api/scores?composer="+tc.query, tc.want)
	}
}

func TestCatalogGenreCounts(t *testing.T) {
	guest := browser(t)
	waltzes := map[string]int{"waltz": 5, "dance": 5, "lyrical": 2, "bright": 3, "classical": 3, "study": 1}
	ids := strings.Join([]string{demoID(105), demoID(104), demoID(22), demoID(104), demoID(18)}, ",")
	const rag = "composer=joplin&genre=ragtime&arranged=true"
	for _, tc := range []struct {
		query string
		total int
		first int
		tags  map[string]int
	}{
		{"genre=waltz&withGenre=lyrical&sort=asc", 2, 27, waltzes},
		{"genre=waltz&withGenre=bright&sort=asc&page=2", 3, 235, waltzes},
		{"genre=waltz&withGenre=study", 1, 95, waltzes},
		{"genre=waltz&withGenre=calm", 0, 0, waltzes},
		{"genre=waltz&withGenre=lyrical&page=3", 2, 0, waltzes},
		{"genre=waltz&composer=bach", 0, 0, map[string]int{}},
		{"composer=handel&genre=dance&withGenre=calm" + handelSample(), 1, 125, map[string]int{"dance": 4, "bright": 2, "lyrical": 1, "calm": 1, "classical": 4}},
		{"composer=joplin&genre=ragtime&withGenre=energetic", 4, 54, map[string]int{"ragtime": 7, "dance": 7, "bright": 6, "energetic": 4, "classical": 7}},
		{rag, 1, 22, map[string]int{"ragtime": 1, "dance": 1, "bright": 1, "classical": 1}},
		{rag + "&ids=" + ids + "&sort=selection", 3, 105, map[string]int{"ragtime": 3, "dance": 3, "bright": 3, "classical": 3}},
		{rag + "&ids=" + ids + "&complete=true", 1, 22, map[string]int{"ragtime": 1, "dance": 1, "bright": 1, "classical": 1}},
	} {
		got := request[facetedCatalog](t, guest, "/api/scores?facets=true&limit=1&"+tc.query, nil)
		if got.Total != tc.total || got.GenreCounts == nil || !maps.Equal(got.GenreCounts, tc.tags) {
			t.Errorf("%s: got total %d, counts %v, want %d and %v", tc.query, got.Total, got.GenreCounts, tc.total, tc.tags)
		}
		first, want := "", ""
		if len(got.Items) > 0 {
			first = got.Items[0].ID
		}
		if tc.first != 0 {
			want = demoID(tc.first)
		}
		if len(got.Items) > 1 || first != want {
			t.Errorf("%s: wrong page, wanted edition %d, got %+v", tc.query, tc.first, got.Items)
		}
	}
	// The strict response decoder also checks that the optional field is absent.
	request[catalog](t, guest, "/api/scores?facets=false&complete=false&genre=waltz", nil)
}

// The manifests identify all free editions and their families. Fetch the
// measured PDF and MIDI properties without applying any catalog filters.
func shortCompletePieces(t *testing.T, guest client) map[int][]contracts.Score {
	t.Helper()
	pieces := map[int][]contracts.Score{}
	seed := testseed.Editions(t)
	editions := append(seed.Classics, seed.Arrangements...)
	for batch := range slices.Chunk(editions, 100) {
		var ids []string
		for _, d := range batch {
			ids = append(ids, demoID(d.Number))
		}
		got := request[catalog](t, guest, "/api/scores?limit=100&sort=selection&ids="+strings.Join(ids, ","), nil)
		if got.Total != len(batch) || len(got.Items) != len(batch) {
			t.Fatalf("got %d of %d editions, want %d", len(got.Items), got.Total, len(batch))
		}
		for i, s := range got.Items {
			d := batch[i]
			if s.ID != ids[i] || s.Price != 0 || !s.Owned || s.Level != d.Level || s.Excerpt != d.Excerpt ||
				s.Pages < 1 || s.DurationMs <= 0 || s.Keyboard == nil {
				t.Fatalf("incorrect metadata for free edition %d: %+v", d.Number, s)
			}
			if !d.Excerpt && s.Pages == 1 && s.DurationMs <= 60_000 {
				base := d.Base
				if base == 0 {
					base = d.Number
				}
				pieces[base] = append(pieces[base], s)
			}
		}
	}
	return pieces
}

func TestShortCompletePieces(t *testing.T) {
	guest := browser(t)
	pieces := shortCompletePieces(t, guest)
	const query = "/api/scores?maxPrice=0&maxPages=1&maxDuration=60&complete=true&facets=true"
	const limit = 50
	for _, tc := range []struct {
		extra  string
		narrow bool
		easy   bool
	}{{"", false, false}, {"&keys=36-84", true, false}, {"&level=1", false, true}, {"&level=1&keys=36-84", true, true}} {
		want := map[string]contracts.Score{}
		for base, editions := range pieces {
			var selected contracts.Score
			for _, s := range editions {
				if tc.narrow && (s.Keyboard.Low < 36 || s.Keyboard.High > 84) || tc.easy && s.Level != 1 {
					continue
				}
				// Prefer a matching original, then the easiest suitable arrangement.
				if s.ID == demoID(base) {
					selected = s
					break
				}
				if selected.ID == "" || s.Level < selected.Level {
					selected = s
				}
			}
			if selected.ID != "" {
				want[selected.ID] = selected
			}
		}
		total := len(want)
		if total == 0 {
			t.Fatalf("%s: no reference editions for this filter", tc.extra)
		}
		for offset := 0; offset < total; offset += limit {
			path := fmt.Sprintf("%s%s&limit=%d&page=%d", query, tc.extra, limit, offset/limit+1)
			got := request[facetedCatalog](t, guest, path, nil)
			if got.Total != total || len(got.Items) != min(limit, total-offset) || got.GenreCounts["classical"] != total {
				t.Fatalf("%s: got %d items of %d, counts %v, want %d", path, len(got.Items), got.Total, got.GenreCounts, total)
			}
			for _, s := range got.Items {
				if !reflect.DeepEqual(s, want[s.ID]) {
					t.Fatalf("%s: unexpected or repeated short edition: %+v", path, s)
				}
				delete(want, s.ID)
			}
		}
	}
}

func TestTeachingExcerpts(t *testing.T) {
	guest := browser(t)
	want := map[string]bool{}
	for _, d := range testseed.Editions(t).Arrangements {
		want[demoID(d.Base)] = false
		want[demoID(d.Number)] = d.Excerpt
	}
	if len(want) == 0 {
		t.Fatal("no teaching editions")
	}
	for ids := range slices.Chunk(slices.Sorted(maps.Keys(want)), 100) {
		path := "/api/scores?limit=100&ids=" + strings.Join(ids, ",") + "&sort=selection"
		all := request[catalog](t, guest, path, nil)
		if all.Total != len(ids) || len(all.Items) != len(ids) {
			t.Fatalf("missing teaching editions: %d of %d", len(all.Items), all.Total)
		}
		var full []string
		for i, s := range all.Items {
			if s.ID != ids[i] || s.Excerpt != want[s.ID] || len(s.Arrangements) < 2 {
				t.Fatalf("incorrect excerpt or missing alternatives for %s", ids[i])
			}
			if !want[s.ID] {
				full = append(full, s.ID)
			}
			for _, a := range s.Arrangements {
				if expected, ok := want[a.ID]; !ok || a.Excerpt != expected {
					t.Errorf("incorrect excerpt mark in comparison: %+v", a)
				}
			}
		}
		complete := request[catalog](t, guest, path+"&complete=true", nil)
		var actual []string
		for _, s := range complete.Items {
			actual = append(actual, s.ID)
		}
		if complete.Total != len(full) || !slices.Equal(actual, full) {
			t.Errorf("got complete editions %v, want %v", actual, full)
		}
	}
}

func TestCatalogFilterValidation(t *testing.T) {
	guest := browser(t)
	request[catalog](t, guest, "/api/scores?maxPages=500&maxDuration=900", nil)
	request[catalog](t, guest, "/api/scores?maxPages=1&maxDuration=1", nil)
	for _, query := range []string{
		"withGenre=bright", "genre=&withGenre=bright", "genre=bright&withGenre=bright",
		"genre=waltz&withGenre=", "genre=waltz&withGenre=missing", "genre=waltz&withGenre=calm&withGenre=bright",
		"composer=", "composer=unknown", "composer=Bach", "composer=bach&composer=bach",
		"tonality=", "tonality=bm", "tonality=C%23%23", "tonality=B%20minor", "tonality=B&tonality=B",
		"tonalityFacets=1", "tonalityFacets=", "tonalityFacets=true&tonalityFacets=false",
		"complete=", "complete=1", "complete=false&complete=true", "facets=yes", "facets=true&facets=true",
		"maxPages=", "maxPages=0", "maxPages=501", "maxPages=2.5", "maxPages=2&maxPages=3",
		"maxDuration=", "maxDuration=-1", "maxDuration=0", "maxDuration=901", "maxDuration=1.5", "maxDuration=1&maxDuration=2",
	} {
		t.Run(query, func(t *testing.T) { guest.check(t, "/api/scores?"+query, nil, 400) })
	}
}
