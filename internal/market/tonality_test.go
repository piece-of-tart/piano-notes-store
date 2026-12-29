package market

import (
	"net/http"
	"net/url"
	"slices"
	"testing"

	"piano/contracts"
)

func TestTonalityArguments(t *testing.T) {
	form := url.Values{
		"title": {"Study"}, "composer": {"Tutor"}, "level": {"1"},
		"price": {"100"}, "rights": {"true"},
	}
	for _, v := range []struct {
		values              []string
		filter, publication bool
	}{
		{nil, true, true}, {[]string{""}, false, true},
		{[]string{"minor"}, true, false}, {[]string{"major"}, true, false},
		{[]string{"C"}, true, true}, {[]string{"F#m"}, true, true},
		{[]string{"Cb"}, true, true}, {[]string{"Bbm"}, true, true},
		{[]string{"C", "C"}, false, false}, {[]string{"", "Bm"}, false, false},
		{[]string{"Cm "}, false, false}, {[]string{"C♯"}, false, false},
		{[]string{"В"}, false, false}, {[]string{"bb"}, false, false},
		{[]string{"H"}, false, false}, {[]string{"F##"}, false, false},
		{[]string{"C\n"}, false, false}, {[]string{"Cm%_"}, false, false},
	} {
		if v.values == nil {
			form.Del("tonality")
		} else {
			form["tonality"] = v.values
		}
		filter, err := tonalityFilter(form)
		if (err == nil) != v.filter || err == nil && filter != form.Get("tonality") {
			t.Errorf("filter %q: got %q, %v", v.values, filter, err)
		}
		score, err := scoreFields(&http.Request{PostForm: form})
		if (err == nil) != v.publication || err == nil && score.Tonality != form.Get("tonality") {
			t.Errorf("publication %q: got %q, %v", v.values, score.Tonality, err)
		}
	}
}

func TestTonalitySearchTerms(t *testing.T) {
	for _, tc := range []struct {
		query        string
		terms, tones []string
	}{
		{"Григ в ля миноре", []string{"григ", " ля миноре "}, []string{"", "Am"}},
		{"in Bb minor Op.35 IV", []string{" bb minor ", " op 35 ", " iv "}, []string{"Bbm", "", ""}},
		{"Бах C-Moll BWV847", []string{"бах", " c moll ", " bwv 847 "}, []string{"", "Cm", ""}},
		{"D899 № 1", []string{" d 899 no 1 "}, []string{""}},
		{"D minor Op10No12", []string{" d minor ", " op 10 no 12 "}, []string{"Dm", ""}},
		{"Grieg Bm", []string{"grieg", " bm "}, []string{"", "Bm"}},
		{"Am Himmel", []string{" am ", "himmel"}, []string{"Am", ""}},
		{"am Himmel", []string{"am", "himmel"}, []string{"", ""}},
		{"В пещере", []string{"в", "пещере"}, []string{"", ""}},
		{"ре", []string{"ре"}, []string{""}},
		{"Прелюдия", []string{"прелюдия"}, []string{""}},
	} {
		terms, tones := searchTerms(tc.query)
		if !slices.Equal(terms, tc.terms) || !slices.Equal(tones, tc.tones) {
			t.Errorf("%s: got terms %q and keys %q", tc.query, terms, tones)
		}
	}
	for query, want := range map[string]string{
		"C# minor": "C#m", "C♯ minor": "C#m", "до-диез минор": "C#m",
		"ре-бемоль мажор": "Db", "D-flat major": "Db", "D♭ major": "Db",
		"си-бемоль минор": "Bbm", "B♭ minor": "Bbm", "Bb minor": "Bbm",
		"B-Dur": "Bb", "H-Dur": "B", "B major": "B", "h-Moll": "Bm",
		"cis-Moll": "C#m", "Es-Dur": "Eb", "As-Dur": "Ab", "Ges-Dur": "Gb",
		"C#m": "C#m", "Bbm": "Bbm", "F♯m": "F#m",
		"в фа мажоре": "F", "соль минор": "Gm", "E major": "E",
	} {
		if _, got := searchTerms(query); !slices.Equal(got, []string{want}) {
			t.Errorf("%s: got %q, want %s", query, got, want)
		}
	}
}

func TestTonalityMigrationAndReseed(t *testing.T) {
	f := openFixture(t)
	ctx := t.Context()
	owner, seller := f.as(t, "seller")
	base := contracts.Score{ID: DemoScoreID(18), Title: "Клавир", Composer: "Композитор",
		Level: 3, Cover: 1, Pages: 1, DurationMs: 20000, PreviewMs: 5000}
	intro := base
	intro.ID, intro.Level = DemoScoreID(102), 1
	seed := func() {
		t.Helper()
		if err := f.PublishDemo(ctx, owner.ID, base, "demo/"+base.ID); err != nil {
			t.Fatal(err)
		}
		if err := f.PublishDemoArrangement(ctx, owner.ID, intro, "demo/"+intro.ID, base.ID); err != nil {
			t.Fatal(err)
		}
	}
	seed()
	if _, err := f.db.ExecContext(ctx, "ALTER TABLE scores DROP COLUMN tonality"); err != nil {
		t.Fatal(err)
	}
	if err := f.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	revision := f.postArrangement(t, seller, "", "1", map[string]string{"workId": intro.ID, "tonality": "Dm"}, 200)
	base.Tonality, intro.Tonality = DemoTonality(18), DemoTonality(102)
	for range 2 {
		if err := f.Migrate(ctx); err != nil {
			t.Fatal(err)
		}
		seed()
		for id, want := range map[string]string{base.ID: "Bm", intro.ID: "Am", revision.ID: "Dm"} {
			v, err := f.getScore(ctx, owner, id)
			if err != nil || v.Tonality != want {
				t.Fatalf("edition %s: got %q, want %q (%v)", id, v.Tonality, want, err)
			}
		}
	}
}
