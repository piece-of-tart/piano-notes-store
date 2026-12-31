//go:build !integration

package market

import (
	"net/http"
	"net/url"
	"slices"
	"testing"
)

func TestTonalityArguments(t *testing.T) {
	t.Parallel()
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
	t.Parallel()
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
