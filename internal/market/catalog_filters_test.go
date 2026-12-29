package market

import (
	"maps"
	"net/url"
	"slices"
	"testing"

	"piano/contracts"
)

func TestCatalogFilterArguments(t *testing.T) {
	for _, tc := range []struct {
		query string
		want  int
	}{
		{"", 0}, {"maxPages=1", 1}, {"maxPages=500", 500},
		{"maxPages=", -1}, {"maxPages=0", -1}, {"maxPages=501", -1},
		{"maxPages=1&maxPages=1", -1}, {"maxPages=%2B1", -1}, {"maxPages=1.0", -1},
	} {
		values, _ := url.ParseQuery(tc.query)
		got, err := catalogMaximum(values, "maxPages", 500)
		if (err != nil) != (tc.want < 0) || err == nil && got != tc.want {
			t.Errorf("%s: got %d (%v), want %d", tc.query, got, err, tc.want)
		}
	}
	if !slices.Contains(composerEditions["joplin"], DemoScoreID(117)) ||
		!slices.Equal(composerEditions["hayden"], []string{DemoScoreID(117)}) ||
		!slices.Contains(composerEditions["beethoven"], DemoScoreID(101)) {
		t.Fatal("composer index lost a coauthor or an arrangement")
	}
}

func TestCatalogFacetFamilies(t *testing.T) {
	f := openFixture(t)
	seller, _ := f.as(t, "seller")
	v := contracts.Score{
		ID: "base", Title: "Study", Composer: "Людвиг ван Бетховен", Level: 3, Cover: 1,
		Arranger: "Учебный фрагмент · Название студии", Tonality: "C",
		Pages: 1, DurationMs: 60_001, PreviewMs: 5000, Genres: []string{"dance", "lyrical"},
	}
	if err := f.PublishDemo(t.Context(), seller.ID, v, v.ID); err != nil {
		t.Fatal(err)
	}
	v.ID, v.Level, v.Pages, v.DurationMs = "intro", 1, 2, 60_000
	v.Tonality = "Am"
	v.Arranger, v.Excerpt, v.Genres = "Анна Петрова", true, []string{"dance", "bright"}
	if err := f.PublishDemoArrangement(t.Context(), seller.ID, v, v.ID, "base"); err != nil {
		t.Fatal(err)
	}

	// Tags from siblings count as options but cannot jointly satisfy a filter.
	all := map[string]int{"dance": 1, "lyrical": 1, "bright": 1}
	base := map[string]int{"dance": 1, "lyrical": 1}
	intro := map[string]int{"dance": 1, "bright": 1}
	for _, tc := range []struct {
		query string
		id    string
		tags  map[string]int
	}{
		{"genre=dance", "base", all},
		{"genre=dance&withGenre=bright", "intro", all},
		{"genre=dance&withGenre=bright&tonality=C", "", base},
		{"genre=dance&withGenre=bright&tonality=minor", "intro", intro},
		{"genre=lyrical&withGenre=bright", "", base},
		{"maxDuration=60", "intro", intro},
		{"maxPages=1&maxDuration=60", "", map[string]int{}},
		{"complete=true", "base", base},
		{"composer=beethoven", "", map[string]int{}},
	} {
		got := decode[struct {
			Total       int
			Items       []contracts.Score
			GenreCounts map[string]int
		}](t, f.request(t, "GET", "scores?facets=true&"+tc.query, "", nil, 200))
		id := ""
		if len(got.Items) > 0 {
			id = got.Items[0].ID
		}
		if got.Total != len(got.Items) || got.Total > 1 || id != tc.id ||
			got.GenreCounts == nil || !maps.Equal(got.GenreCounts, tc.tags) {
			t.Errorf("%s: got %+v, want %q and %v", tc.query, got, tc.id, tc.tags)
		}
	}
}
