//go:build integration

package market

import (
	"net/url"
	"strings"
	"testing"

	"piano/contracts"
)

func TestSearchPreciseReferences(t *testing.T) {
	f := openFixture(t)
	seller, _ := f.as(t, "seller")
	for id, title := range map[string]string{
		"key":           "Прелюдия до минор (Prelude in C minor)",
		"sharp":         "Прелюдия до-диез минор (Prelude in C-sharp minor)",
		"flat":          "Prelude in E♭ major",
		"german":        "Am Himmel",
		"other":         "Прелюдия ре минор (Prelude in D minor)",
		"part":          "Соната № 19, Op. 49 No. 1",
		"suffix":        "Полонез, BWV Anh. 117a",
		"appendix":      "Менуэт, BWV Anhang 113",
		"main":          "Кантата, BWV 113",
		"compact":       "Менуэт, BWVAnh116",
		"first":         "Патетическая соната. I. Grave",
		"second":        "Патетическая соната. II. Adagio cantabile",
		"third":         "Патетическая соната. III. Rondo",
		"fourth":        "Соната. IV. Finale",
		"digits":        "Сюита для детей. Часть 2",
		"ordinal":       "Piano Concerto. 4th Movement",
		"written":       "Танцевальная сюита. Третья часть",
		DemoScoreID(66): "Сонатина, соч. 20 № 1. II. Andante",
	} {
		v := contracts.Score{ID: id, Title: title, Composer: "Composer", Level: 2, Cover: 1, Pages: 1, DurationMs: 20000, PreviewMs: 5000}
		if err := f.PublishDemo(t.Context(), seller.ID, v, id); err != nil {
			t.Fatal(err)
		}
	}
	for query, want := range map[string]string{
		"ре минор прелюдия": "other", "прелюдия до минор": "key",
		"C minor Prelude": "key", "C-sharp minor": "sharp",
		"C# minor": "sharp", "до♯ минор": "sharp", "E-flat major": "flat", "E major": "",
		"Am Himmel":    "german",
		"BWV Anh.117a": "suffix", "BWV Anh.117b": "",
		"BWV Anh. 113": "appendix", "BWV 113": "main", "BWVAnh113": "appendix",
		"BWV Anhang 116": "compact", "BWV 116": "",
		"ор.49 №1": "part", "Op.49 №19": "", "Соната №19": "part",
		"Патетическая соната I": "first", "Патетическая соната II": "second",
		"Патетическая соната 2 часть": "second", "Патетическая соната III": "third",
		"Патетическая часть 3": "third", "Патетическая IV": "",
		"Соната 4 часть": "fourth", "Соната № 4": "",
		"Для детей 2 часть": "digits", "Сюита для детей II часть": "digits",
		"Concerto часть IV": "ordinal", "Concerto movement 4": "ordinal",
		"Танцевальная сюита 3rd movement": "written",
		"Сонатина 1 часть":                "", "Сонатина 2-я часть": DemoScoreID(66),
	} {
		page := decode[struct{ Items []contracts.Score }](t, f.request(t, "GET", "scores?q="+url.QueryEscape(query), "", nil, 200))
		var ids []string
		for _, score := range page.Items {
			ids = append(ids, score.ID)
		}
		if strings.Join(ids, ",") != want {
			t.Errorf("%q: got %v, want %s", query, ids, want)
		}
	}
	// A title is searchable even if the publisher did not specify a key.
	// A missing key must not default to major or contribute to either mode.
	for _, filter := range []string{"major", "minor", "Cm"} {
		page := decode[struct {
			Total          int
			TonalityCounts map[string]int
		}](t, f.request(t, "GET", "scores?tonalityFacets=true&tonality="+filter, "", nil, 200))
		if page.Total != 0 || page.TonalityCounts == nil || len(page.TonalityCounts) != 0 {
			t.Errorf("%s matched scores of unknown tonality: %+v", filter, page)
		}
	}
}

func TestCatalogSearchWithKeyboard(t *testing.T) {
	f := openFixture(t)
	seller, _ := f.as(t, "seller")
	v := contracts.Score{
		ID: "original", Title: "Солёное море, соч. 10 № 1", Composer: "Frédéric Étoile",
		Level: 3, Price: 500, Cover: 1, Pages: 1, DurationMs: 20000, PreviewMs: 5000,
		Keyboard: &contracts.Keyboard{Low: 31, High: 100},
	}
	if err := f.PublishDemo(t.Context(), seller.ID, v, v.ID); err != nil {
		t.Fatal(err)
	}
	v.ID, v.Arranger, v.Level, v.Price = "easy", "Андрей", 1, 0
	v.Keyboard = &contracts.Keyboard{Low: 36, High: 96}
	if err := f.PublishDemoArrangement(t.Context(), seller.ID, v, v.ID, "original"); err != nil {
		t.Fatal(err)
	}
	v.ID, v.Title, v.Price, v.Keyboard = "unknown", "Озеро", 200, nil
	if err := f.PublishDemo(t.Context(), seller.ID, v, v.ID); err != nil {
		t.Fatal(err)
	}

	check := func(query, params string, total int, want string) {
		t.Helper()
		path := "scores?q=" + url.QueryEscape(query) + params
		page := decode[struct {
			Items []contracts.Score
			Total int
		}](t, f.request(t, "GET", path, "", nil, 200))
		var ids []string
		for _, score := range page.Items {
			ids = append(ids, score.ID)
			if score.Owned != (score.ID == "easy") {
				t.Errorf("wrong ownership on %s", score.ID)
			}
		}
		if page.Total != total || strings.Join(ids, ",") != want {
			t.Errorf("%q %s: got %v total %d, want %s total %d", query, params, ids, page.Total, want, total)
		}
	}
	check("море ETOILE соленое", "", 1, "original")
	check("море FRE\u0301DE\u0301RIC АНДРЕЙ", "", 1, "easy")
	check("op10 No.1", "", 1, "original")
	check("op1", "", 0, "")
	check("%_", "", 0, "")
	check("\u0301", "", 0, "")
	check("ETOILE", "&sort=asc&limit=1&page=2", 2, "original")
	check("ETOILE", "&keys=0-127", 1, "original")
	check("ETOILE", "&keys=36-96&arranged=true", 1, "easy")
	check("море", "&keys=36-96&level=3", 0, "")
	check("море", "&keys=37-96", 0, "")
	check("море", "&keys=36-95", 0, "")
	check("море", "&ids=easy,unknown,original&sort=selection&keys=0-127", 2, "easy,original")
	f.request(t, "GET", "scores?keys=36-96&keys=21-108", "", nil, 400)
	f.request(t, "GET", "scores?keys=121-128", "", nil, 400)
}
