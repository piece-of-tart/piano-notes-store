//go:build !integration

package market

import (
	"net/url"
	"slices"
	"testing"
)

func TestSearchTerms(t *testing.T) {
	t.Parallel()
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

func TestKeyboardFilter(t *testing.T) {
	t.Parallel()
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
