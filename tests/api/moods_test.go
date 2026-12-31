//go:build integration

package api_test

import (
	"maps"
	"reflect"
	"slices"
	"testing"

	"piano/contracts"
)

type moodCatalog struct {
	catalog
	MoodExamples map[string]contracts.Score `json:"moodExamples"`
}

func TestCatalogMoodExamples(t *testing.T) {
	guest := browser(t)
	const url = "/api/scores?moodExamples="
	request[catalog](t, guest, url+"false", nil)
	for _, value := range []string{"", "1", "yes", "true&moodExamples=false", "true&moodExamples=true"} {
		guest.check(t, url+value, nil, 400)
	}
	editorial := map[string]int{"calm": 15, "lyrical": 19, "bright": 22, "energetic": 25, "dramatic": 16, "horror": 21}
	grieg := func(n int) map[string]int {
		return map[string]int{"dramatic": n, "energetic": n, "horror": n}
	}
	for _, tc := range []struct {
		query string
		want  map[string]int
	}{
		{"", editorial},
		{"sort=desc&limit=1&page=200", editorial},
		{"ids=" + demoID(1), map[string]int{"calm": 1, "lyrical": 1}},
		{"ids=" + demoID(1) + "&maxPrice=0", map[string]int{}},
		{"ids=" + demoID(1) + "," + demoID(19), map[string]int{"calm": 19, "lyrical": 19}},
		{"ids=" + demoID(19) + "," + demoID(15) + "&sort=selection", map[string]int{"calm": 15, "lyrical": 19}},
		{"composer=grieg&arranged=true", grieg(18)},
		{"composer=grieg&arranged=true&tonality=Bm&keys=28-103", grieg(103)},
		{"composer=grieg&level=1&arranged=true&tonality=Am", grieg(102)},
		{"composer=grieg&level=1&arranged=true&complete=true", map[string]int{}},
		{"composer=grieg&arranged=true&ids=" + demoID(103), grieg(103)},
		{"q=WoO59&genre=lyrical&level=1", map[string]int{"lyrical": 101}},
		{"composer=chopin&arranged=true&keys=36-84", map[string]int{"dramatic": 128, "lyrical": 128}},
		{"composer=schumann&arranged=true&level=1&maxPages=1&maxDuration=60&complete=true",
			map[string]int{"calm": 130, "lyrical": 130, "bright": 130}},
		{"composer=schumann&maxDuration=1", map[string]int{}},
	} {
		got := request[moodCatalog](t, guest, url+"true&"+tc.query, nil)
		if got.MoodExamples == nil || len(got.MoodExamples) != len(tc.want) {
			t.Fatalf("%s: wrong mood keys: %v", tc.query, got.MoodExamples)
		}
		for tag, number := range tc.want {
			example := got.MoodExamples[tag]
			if example.ID != demoID(number) || example.State != "published" || !slices.Contains(example.Genres, tag) {
				t.Fatalf("%s: expected %s example #%d, got %+v", tc.query, tag, number, example)
			}
			detail := request[contracts.Score](t, guest, "/api/scores/"+example.ID, nil)
			if !reflect.DeepEqual(example, detail) {
				t.Fatalf("%s: example for %s differs from its edition", tc.query, tag)
			}
		}
	}
}

func TestMoodExamplesIgnoreSecondaryGenre(t *testing.T) {
	guest := browser(t)
	type fullCatalog struct {
		moodCatalog
		GenreCounts    map[string]int `json:"genreCounts"`
		TonalityCounts map[string]int `json:"tonalityCounts"`
	}
	const path = "/api/scores?moodExamples=true&facets=true&tonalityFacets=true&genre=waltz&limit=1"
	got := request[fullCatalog](t, guest, path+"&withGenre=calm", nil)
	all := request[fullCatalog](t, guest, path, nil)
	if got.Total != 0 || len(got.Items) != 0 || len(got.TonalityCounts) != 0 ||
		all.Total != 5 || len(all.Items) != 1 || !maps.Equal(got.GenreCounts, all.GenreCounts) ||
		!reflect.DeepEqual(got.MoodExamples, all.MoodExamples) || len(got.MoodExamples) != 2 {
		t.Fatalf("secondary mood or page leaked into examples: %+v", got)
	}
	for _, tag := range []string{"lyrical", "bright"} {
		s := got.MoodExamples[tag]
		if !s.Owned || s.Price != 0 || !slices.Contains(s.Genres, tag) || !slices.Contains(s.Genres, "waltz") {
			t.Fatalf("wrong waltz example for %s: %+v", tag, s)
		}
	}
}
