package market

import (
	"net/url"
	"slices"
	"strings"
	"testing"

	"piano/contracts"
)

func TestSearchTerms(t *testing.T) {
	for query, want := range map[string][]string{
		"":                 {},
		"%_":               {"%_"},
		"WoO59":            {" woo 59 "},
		"BWV 847":          {" bwv 847 "},
		"BWV847 Bach":      {" bwv 847 ", "bach"},
		"KV309":            {" k 309 "},
		"ОПУС10 №1":        {" op 10 no 1 "},
		"соч. 10 Nr. 1":    {" op 10 no 1 "},
		"Op.10 No.1":       {" op 10 no 1 "},
		"Op10No12":         {" op 10 no 12 "},
		"ор.10№12":         {" op 10 no 12 "},
		"BWV Anh. 117a":    {" bwv anh 117a "},
		"BWVAnh113":        {" bwv anh 113 "},
		"BWV Anhang 116":   {" bwv anh 116 "},
		"BWV 113":          {" bwv 113 "},
		"Anh.126":          {" anh 126 "},
		"Бах BWV Anh. 116": {"бах", " bwv anh 116 "},
		"Из тетради Анны Магдалены Бах":      {"тетрад", "анны", "магдалены"},
		"Мюзет — тетрадь Анны Магдалены Бах": {"мюзет", "тетрадь", "анны", "магдалены"},
		"Анна Магдалена Бах":                 {"анна", "магдалена"},
		"Notebook for Anna Magdalena Bach":   {"anna", "magdalena", "notebook"},
		"Anna Magdalena Bach Notebook":       {"anna", "magdalena", "notebook"},
		"Menuett G-Dur":                      {"menuett", " g dur "},
		"Menuett g-Moll":                     {"menuett", " g moll "},
		"C. P. E. Bach":                      {"emanuel", "bach"},
		"КФЭ Бах":                            {"эмануэль", "бах"},
		"J.S. Bach C minor":                  {"sebastian", "bach", " c minor "},
		"И. С. Бах":                          {"себастьян", "бах"},
		"Bach C minor":                       {"bach", " c minor "},
		"до-диез минор Бах":                  {" до sharp минор ", "бах"},
		"до♯ минор Бах":                      {" до sharp минор ", "бах"},
		"Bach C# minor":                      {"bach", " c sharp minor "},
		"10/12 Chopin":                       {" 10 ", " 12 ", "chopin"},
		"Étude — Лёгкая":                     {"étude", "лёгкая"},
		"Патетическая соната II":             {"патетическая", "соната", " ii "},
		"Патетическая 2 часть":               {"патетическая", " часть ii "},
		"Патетическая 2-я часть":             {"патетическая", " часть ii "},
		"часть 3":                            {" часть iii "},
		"часть IV":                           {" часть iv "},
		"Соната 2 часть 4":                   {"соната", " 2 ", " часть iv "},
		"Соната 2 часть IV":                  {"соната", " 2 ", " часть iv "},
		"Вторая соната":                      {"вторая", "соната"},
		"четвёртая часть":                    {" часть iv "},
		"третья часть":                       {" часть iii "},
		"3rd movement":                       {" часть iii "},
		"4th movement":                       {" часть iv "},
		"4th":                                {" 4 ", "th"},
		"Sonata 2 movement 4":                {"sonata", " 2 ", " часть iv "},
		"fourth movement":                    {" часть iv "},
		"Соната № 19 I":                      {" соната no 19 ", " i "},
		"Sonata No. 1":                       {" sonata no 1 "},
		"Соната №1, соч. 2 №1":               {" соната no 1 ", " op 2 no 1 "},
		"Op.49 №2 часть 1":                   {" op 49 no 2 ", " часть i "},
		"экспромт 4":                         {"экспромт", " 4 "},
		"ХТК I":                              {" хтк i "},
		"WTC 1 Praeludium II":                {" wtc i ", "praeludium", " ii "},
	} {
		if got, tones := searchTerms(query); got == nil || !slices.Equal(got, want) || len(got) != len(tones) {
			t.Errorf("%q: got %q, want %q", query, got, want)
		}
	}
}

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

func TestKeyboardFilter(t *testing.T) {
	for _, test := range []struct {
		query     string
		low, high int
	}{
		{"", -1, -1}, {"keys=0-127", 0, 127}, {"keys=36-96", 36, 96}, {"keys=126-127", 126, 127},
	} {
		params, err := url.ParseQuery(test.query)
		if err != nil {
			t.Fatal(err)
		}
		low, high, err := keyboardFilter(params)
		if err != nil || low != test.low || high != test.high {
			t.Errorf("keys %q: got %d-%d, %v", test.query, low, high, err)
		}
	}
	for _, value := range []string{"", "-", "-1-96", "00", "36-36", "96-36", "36-128", "36-1270", "36 -96", "36-96 ", "36-96\n", "36.5-96", "36+96", "36-96-98"} {
		if _, _, err := keyboardFilter(url.Values{"keys": {value}}); err == nil {
			t.Errorf("accepted keys=%q", value)
		}
	}
	if _, _, err := keyboardFilter(url.Values{"keys": {"36-96", "36-96"}}); err == nil {
		t.Fatal("accepted repeated keys")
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
