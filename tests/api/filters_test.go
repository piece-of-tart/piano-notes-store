package api_test

import (
	"maps"
	"slices"
	"strings"
	"testing"
)

type facetedCatalog struct {
	catalog
	GenreCounts map[string]int `json:"genreCounts"`
}

func TestCatalogComposers(t *testing.T) {
	guest := browser(t)
	for _, tc := range []struct {
		query string
		want  []int
	}{
		{"beethoven", []int{13, 36, 60, 73, 87, 93, 109, 110, 111, 112, 121}},
		{"beethoven&level=1&q=WoO59", []int{101}},
		{"beethoven&level=1&q=WoO59&complete=true", nil},
		{"beethoven&genre=sonata&withGenre=dramatic", []int{109, 110, 121}},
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
		{"joplin", []int{22, 54, 88, 116, 117, 118, 119, 120}},
		{"hayden", []int{117}},
		{"haydn", []int{46, 90}},
		{"bach&q=BWV+Anh.+118", nil},
		{"bach&q=BWV+Anh.+113", nil},
		{"petzold&q=BWV+Anh.+116", nil},
		{"petzold&genre=dance", []int{106, 107}},
		{"handel&genre=dance", []int{44, 53, 77, 125}},
		{"czerny&genre=study", []int{40, 52, 67, 83, 127}},
		{"panov&genre=waltz&withGenre=lyrical", []int{4}},
		{"joplin&ids=" + demoID(117) + "," + demoID(105) + "," + demoID(22) + "," + demoID(18) + "&sort=selection", []int{117, 105, 22}},
	} {
		got := request[catalog](t, guest, "/api/scores?composer="+tc.query, nil)
		var actual, want []string
		for _, score := range got.Items {
			actual = append(actual, score.ID)
		}
		for _, number := range tc.want {
			want = append(want, demoID(number))
		}
		if !strings.Contains(tc.query, "sort=selection") {
			slices.Sort(actual)
		}
		if got.Total != len(want) || !slices.Equal(actual, want) {
			t.Errorf("%s: got total %d and IDs %v, want %v", tc.query, got.Total, actual, want)
		}
	}
}

func TestCatalogGenreCounts(t *testing.T) {
	guest := browser(t)
	waltzes := map[string]int{"waltz": 4, "dance": 4, "lyrical": 2, "bright": 2, "classical": 2, "study": 1}
	ids := strings.Join([]string{demoID(105), demoID(104), demoID(22), demoID(104), demoID(18)}, ",")
	const rag = "composer=joplin&genre=ragtime&arranged=true"
	for _, tc := range []struct {
		query string
		total int
		first int
		tags  map[string]int
	}{
		{"genre=waltz&withGenre=lyrical&sort=asc", 2, 27, waltzes},
		{"genre=waltz&withGenre=bright&sort=asc&page=2", 2, 7, waltzes},
		{"genre=waltz&withGenre=study", 1, 95, waltzes},
		{"genre=waltz&withGenre=calm", 0, 0, waltzes},
		{"genre=waltz&withGenre=lyrical&page=3", 2, 0, waltzes},
		{"genre=waltz&composer=bach", 0, 0, map[string]int{}},
		{"composer=handel&genre=dance&withGenre=calm", 1, 125, map[string]int{"dance": 4, "bright": 2, "lyrical": 1, "calm": 1, "classical": 4}},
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

func TestShortCompletePieces(t *testing.T) {
	guest := browser(t)
	const query = "/api/scores?maxPrice=0&maxPages=1&maxDuration=60&complete=true&facets=true&limit=100"
	for _, tc := range []struct {
		extra string
		want  int
	}{{"", 35}, {"&keys=36-84", 18}, {"&level=1", 23}, {"&level=1&keys=36-84", 16}} {
		got := request[facetedCatalog](t, guest, query+tc.extra, nil)
		if got.Total != tc.want || len(got.Items) != tc.want || got.GenreCounts["classical"] != tc.want {
			t.Fatalf("%s: got %d items of %d, counts %v, want %d", tc.extra, len(got.Items), got.Total, got.GenreCounts, tc.want)
		}
		for _, s := range got.Items {
			if s.Price != 0 || s.Pages != 1 || s.DurationMs > 60_000 || s.Excerpt {
				t.Errorf("unexpected short edition: %+v", s)
			}
			if strings.Contains(tc.extra, "keys=") && (s.Keyboard == nil || s.Keyboard.Low < 36 || s.Keyboard.High > 84) {
				t.Errorf("edition %s does not fit C2–C6: %+v", s.ID, s.Keyboard)
			}
			if strings.Contains(tc.extra, "level=") && s.Level != 1 {
				t.Errorf("unexpected level for %s: %d", s.ID, s.Level)
			}
		}
	}
}

func TestTeachingExcerpts(t *testing.T) {
	guest := browser(t)
	want := map[string]bool{}
	var ids, full []string
	for _, n := range []int{13, 16, 18, 19, 22, 34, 101, 102, 103, 104, 105, 128, 129, 130} {
		id := demoID(n)
		ids = append(ids, id)
		want[id] = n == 101 || n == 102 || n == 104 || n == 105
		if !want[id] {
			full = append(full, id)
		}
	}
	path := "/api/scores?limit=100&ids=" + strings.Join(ids, ",") + "&sort=selection"
	all := request[catalog](t, guest, path, nil)
	if all.Total != len(ids) || len(all.Items) != len(ids) {
		t.Fatalf("missing teaching editions: %d of %d", len(all.Items), all.Total)
	}
	for _, s := range all.Items {
		if s.Excerpt != want[s.ID] || len(s.Arrangements) < 2 {
			t.Errorf("incorrect excerpt or missing alternatives for %s", s.ID)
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
		t.Errorf("unexpected complete editions: %v", actual)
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
