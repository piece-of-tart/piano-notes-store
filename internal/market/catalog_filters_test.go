//go:build !integration

package market

import (
	"encoding/json"
	"net/url"
	"os"
	"slices"
	"strings"
	"testing"

	"piano/internal/testseed"
)

// New editions must be reachable through the catalog indexes even when the
// PostgreSQL integration suite isn't running.
func TestCatalogIndexes(t *testing.T) {
	t.Parallel()
	composers := seedComposers(t)
	composerEditions := seedComposerEditions(t)
	credits := map[string][]string{}
	for _, c := range composers {
		for _, id := range composerEditions[c.Key] {
			credits[id] = append(credits[id], c.Name)
		}
	}
	var aliases map[string]string
	if err := json.Unmarshal([]byte(workAliases), &aliases); err != nil {
		t.Fatal(err)
	}
	seed := testseed.Editions(t)
	classics := seed.Classics
	for _, d := range classics {
		if strings.TrimSpace(aliases[DemoScoreID(d.Number)]) == "" {
			t.Errorf("missing search aliases for %d", d.Number)
		}
	}
	editions := append(seed.Originals, classics...)
	for _, d := range append(editions, seed.Arrangements...) {
		if metadata(t).Tonalities[d.Number] == "" {
			t.Errorf("missing tonality for %d", d.Number)
		}
		names := credits[DemoScoreID(d.Number)]
		want := strings.Split(d.Composer, " и ")
		if d.Composer == "Неизвестный автор" {
			want = nil
		}
		slices.Sort(names)
		slices.Sort(want)
		if !slices.Equal(names, want) {
			t.Errorf("edition %d indexed under %v, want %v", d.Number, names, want)
		}
	}
}

func TestCatalogFilterArguments(t *testing.T) {
	t.Parallel()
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
	composerEditions := seedComposerEditions(t)
	if !slices.Contains(composerEditions["joplin"], DemoScoreID(117)) ||
		!slices.Equal(composerEditions["hayden"], []string{DemoScoreID(117)}) ||
		!slices.Contains(composerEditions["beethoven"], DemoScoreID(101)) {
		t.Fatal("composer index lost a coauthor or an arrangement")
	}
}

type seedProfile struct {
	Kind string
	Key  string `json:"slug"`
	Name string `json:"title"`
	Body struct{ Editions []int }
}

func seedComposers(t *testing.T) []seedProfile {
	t.Helper()
	data, err := os.ReadFile("../../seed/editorial.json")
	if err != nil {
		t.Fatal(err)
	}
	var entries []seedProfile
	if err := json.Unmarshal(data, &entries); err != nil {
		t.Fatal(err)
	}
	return slices.DeleteFunc(entries, func(p seedProfile) bool { return p.Kind != "composer" })
}
func seedComposerEditions(t *testing.T) map[string][]string {
	t.Helper()
	index := map[string][]string{}
	for _, p := range seedComposers(t) {
		for _, n := range p.Body.Editions {
			index[p.Key] = append(index[p.Key], DemoScoreID(n))
		}
	}
	return index
}
