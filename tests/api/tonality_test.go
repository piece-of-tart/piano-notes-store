//go:build integration

package api_test

import (
	"maps"
	"net/url"
	"strings"
	"testing"

	"piano/contracts"
	"piano/internal/testseed"
)

type tonalCatalog struct {
	catalog
	TonalityCounts map[string]int `json:"tonalityCounts"`
}

func TestCatalogTonalities(t *testing.T) {
	guest := browser(t)
	want := map[string]string{demoID(18): "Bm", demoID(102): "Am", demoID(103): "Bm"}
	for _, tc := range []struct {
		query string
		id    int
	}{
		{"Am", 102}, {"Bm", 18}, {"minor", 18}, {"major", 0},
		{"Bm&level=2", 103}, {"Am&complete=true", 0}, {"Bm&keys=28-103", 103}, {"Bm&keys=36-96", 0},
	} {
		got := request[tonalCatalog](t, guest, "/api/scores?composer=grieg&arranged=true&tonalityFacets=true&tonality="+tc.query, nil)
		if got.Total != len(got.Items) || got.Total > 1 || (got.Total == 0) != (tc.id == 0) {
			t.Fatalf("%s: unexpected selection %+v", tc.query, got)
		}
		if strings.IndexByte(tc.query, '&') < 0 && !maps.Equal(got.TonalityCounts, map[string]int{"Bm": 1, "Am": 1, "minor": 1}) {
			t.Errorf("%s: counted versions as different works: %v", tc.query, got.TonalityCounts)
		}
		if tc.id == 0 {
			continue
		}
		s := got.Items[0]
		if s.ID != demoID(tc.id) || s.Tonality != want[s.ID] || len(s.Arrangements) != len(want) {
			t.Fatalf("%s: wrong version or incomplete comparison: %+v", tc.query, s)
		}
		for _, a := range s.Arrangements {
			if a.Tonality == "" || a.Tonality != want[a.ID] {
				t.Errorf("incorrect tonality in comparison: %+v", a)
			}
		}
	}

	path := "/api/scores?tonalityFacets=true&tonality=Bm&sort=selection&limit=1&page=2&ids=" +
		strings.Join([]string{demoID(103), demoID(102), demoID(18), demoID(103)}, ",")
	got := request[tonalCatalog](t, guest, path, nil)
	if got.Total != 2 || len(got.Items) != 1 || got.Items[0].ID != demoID(18) ||
		!maps.Equal(got.TonalityCounts, map[string]int{"Am": 1, "Bm": 2, "minor": 3}) {
		t.Fatalf("counts should include each selected edition once before pagination: %+v", got)
	}
	request[catalog](t, guest, "/api/scores?tonalityFacets=false&tonality=major", nil)
}

func TestCatalogTonalityWithGenreCounts(t *testing.T) {
	guest := browser(t)
	query := "/api/scores?facets=true&tonalityFacets=true&composer=handel&genre=dance&tonality=D" + handelSample() + "&withGenre="
	for _, tc := range []struct {
		tag   string
		total int
		tones map[string]int
	}{
		{"calm", 1, map[string]int{"D": 1, "major": 1}},
		{"lyrical", 0, map[string]int{"Dm": 1, "minor": 1}},
		{"horror", 0, map[string]int{}},
	} {
		got := request[struct {
			tonalCatalog
			GenreCounts map[string]int `json:"genreCounts"`
		}](t, guest, query+tc.tag, nil)
		if got.Total != tc.total || len(got.Items) != tc.total || got.TonalityCounts == nil ||
			!maps.Equal(got.TonalityCounts, tc.tones) ||
			!maps.Equal(got.GenreCounts, map[string]int{"dance": 2, "classical": 2, "bright": 1, "calm": 1}) {
			t.Errorf("%s: filters applied to the wrong facet: %+v", tc.tag, got)
		}
	}
}

func TestSellerTonality(t *testing.T) {
	seller, moderator, guest := browser(t), browser(t), browser(t)
	for role, account := range map[string]client{"seller": seller, "moderator": moderator} {
		request[contracts.User](t, account, "/api/login", fields{"email": role + "@piano.test", "password": "piano-demo"})
	}
	p := publication{composer: "Проверка тональности"}
	for _, values := range [][]string{{"major"}, {"A♭"}, {"C", "C"}} {
		p.tonalities = values
		seller.check(t, "/api/scores", p.form(t), 400)
	}
	p.tonalities = []string{"F#m"}
	draft := p.upload(t, seller, "draft")
	if draft.Tonality != "F#m" {
		t.Fatal("missing seller tonality")
	}
	p.id, p.workID = draft.ID, draft.WorkID
	p.tonalities = nil
	p.pdf, p.midi = testseed.Editions(t).Originals[0].PDF, fixture(t, "tempo.mid")
	if got := p.upload(t, seller, "ready"); got.Tonality != "F#m" {
		t.Fatal("omitting tonality on file replacement lost the previous value")
	}
	p.pdf, p.midi = nil, nil
	p.tonalities = []string{""}
	if got := p.upload(t, seller, "ready"); got.Tonality != "" {
		t.Fatal("explicit empty tonality did not clear the value")
	}
	p.tonalities = []string{"Gb"}
	p.upload(t, seller, "ready")
	p.tonalities = nil
	if got := p.upload(t, seller, "ready"); got.Tonality != "Gb" {
		t.Fatal("omitting tonality in a metadata edit lost the previous value")
	}
	seller.transition(t, p.id, "submit", "", "in_review")
	moderator.transition(t, p.id, "approve", "", "published")
	path := "/api/scores?ids=" + p.id + "&tonalityFacets=true"
	for _, tc := range []struct {
		query string
		total int
	}{
		{"&tonality=Gb", 1}, {"&tonality=F%23", 0}, {"&tonality=major", 1}, {"&tonality=minor", 0},
		{"&q=" + url.QueryEscape("Концерт соль-бемоль мажор"), 1},
	} {
		got := request[tonalCatalog](t, guest, path+tc.query, nil)
		if got.Total != tc.total || len(got.Items) != tc.total ||
			got.Total > 0 && got.Items[0].Tonality != "Gb" ||
			!maps.Equal(got.TonalityCounts, map[string]int{"Gb": 1, "major": 1}) {
			t.Errorf("%s: wrong seller data: %+v", tc.query, got)
		}
	}
	moderator.transition(t, p.id, "unlist", "Проверка завершена", "unlisted")
	if got := request[tonalCatalog](t, guest, path, nil); got.Total != 0 || len(got.TonalityCounts) != 0 {
		t.Fatal("unlisted score still counted")
	}
}
