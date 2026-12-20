//go:build integration

package api_test

import (
	"fmt"
	"net/url"
	"slices"
	"strings"
	"testing"

	"piano/internal/testseed"
)

// Compare all pages, including cycles that exceed the default page size.
// Explicit selections also have to preserve the order supplied by the caller.
func checkCatalogIDs(t *testing.T, guest client, path string, numbers []int) {
	t.Helper()
	var actual, want []string
	for _, n := range numbers {
		want = append(want, demoID(n))
	}
	const limit = 12
	for page := 1; ; page++ {
		got := request[catalog](t, guest, fmt.Sprintf("%s&limit=%d&page=%d", path, limit, page), nil)
		count := min(limit, len(want)-len(actual))
		if got.Total != len(want) || len(got.Items) != count {
			t.Fatalf("%s, page %d: got %d of %d, want %d of %d", path, page, len(got.Items), got.Total, count, len(want))
		}
		for _, score := range got.Items {
			actual = append(actual, score.ID)
		}
		if len(actual) == len(want) {
			break
		}
	}
	if !strings.Contains(path, "&sort=selection") {
		slices.Sort(actual)
		slices.Sort(want)
	}
	if !slices.Equal(actual, want) {
		t.Errorf("%s: got IDs %v, want %v", path, actual, want)
	}
}

// Use the editions seeded by the real CLI. A free-text query still returns one
// row per work, unless the caller explicitly selects individual editions.
func TestCatalogSearch(t *testing.T) {
	guest := browser(t)
	id := demoID
	notebook := []int{23, 32, 37, 50, 58, 63, 72, 106, 107, 123, 124, 126, 177, 178}
	classics := testseed.Editions(t).Classics
	exercises := classicalNumbers(classics, "Карл Черни", "соч. 821")
	handel := classicalNumbers(classics, "Георг Фридрих Гендель", "")
	sample := handelSample()
	aylesford := []int{149, 150, 44, 151, 152, 29, 153, 154, 53, 125, 155, 77, 156, 157, 158, 159, 160, 161, 162, 231}
	for _, tc := range []struct {
		query, filters string
		want           []int
	}{
		{"  FÜR    ELISE  ", "", []int{13}},
		{"Elise Beethoven", "", []int{13}},
		{"Бетховен Элиза", "", []int{13}},
		{"woo59", "&level=1", []int{101}},
		{"Fur Elise", "&level=3", nil},
		{"Fur Elise", "&keys=36-96", []int{101}},
		{"Fur Elise", "&keys=36-96&level=2", nil},
		{"In the Hall of the Mountain King", "", []int{18}},
		{"горный король", "", []int{18}},
		{"Григ Mountain", "&level=1&arranged=true", []int{102}},
		{"Григ ля минор", "", []int{102}},
		{"Григ в ля миноре", "&complete=true", nil},
		{"Григ си минор", "", []int{18, 49}},
		{"Grieg Bm", "", []int{18, 49}},
		{"Grieg in B minor", "&level=2&arranged=true", []int{103}},
		{"Григ си минор", "&level=1&arranged=true", nil},
		{"Григ H-Moll", "&tonality=Am", nil},
		{"Григ си минор", "&ids=" + id(103) + "," + id(102) + "," + id(18) + "&sort=selection", []int{103, 18}},
		{"Peer Gynt", "&level=2", []int{49, 103}},
		{"дебюсси clair", "", []int{15}},
		{"Clair de Lune", "", []int{15}},
		{"Детские сцены", "&arranged=true&complete=true", []int{19, 34}},
		{"Kinderszenen", "&arranged=true&complete=true&level=1", []int{129, 130}},
		{"Schumann Träumerei", "&complete=true&level=1", []int{129}},
		{"О чужих краях и людях", "&complete=true&level=1", []int{130}},
		{"Schumann Op. 15 No. 1", "&ids=" + id(129) + "," + id(130) + "," + id(34) + "&sort=selection", []int{130, 34}},
		{"Moonlight Sonata", "", nil},
		{"Лунная соната", "", nil},
		{"Beethoven Лунный", "", nil},
		{"Joplin", "", classicalNumbers(classics, "Скотт Джоплин", "")},
		{"Scott Hayden", "", []int{117}},
		{"Джоплин Sunflower", "", []int{117}},
		{"Ананасовый регтайм", "", []int{120}},
		{"Pine-Apple Rag Джоплин", "&level=3&maxPrice=0", []int{120}},
		{"Pineapple Rag", "&composer=hayden", nil},
		{"Joplin", "&genre=ragtime&level=1", []int{104}},
		{"Scott Entertainer", "&level=2", []int{105}},
		{"Maple Leaf", "", []int{54}},
		{"Утешение", "", []int{88, 92}},
		{"Утешение Joplin", "", []int{88}},
		{"Bach", "", append(classicalNumbers(classics, "Иоганн Себастьян Бах", ""), 233)},
		{"Bach", "&composer=bach", classicalNumbers(classics, "Иоганн Себастьян Бах", "")},
		{"Эмануэль Бах", "", []int{233}},
		{"C. P. E. Bach", "", []int{233}},
		{"К. Ф. Э. Бах", "", []int{233}},
		{"J. S. Bach", "", classicalNumbers(classics, "Иоганн Себастьян Бах", "")},
		{"И. С. Бах", "&composer=cpe-bach", nil},
		{"HWV 584", "", []int{231}},
		{"Scarlatti", "", []int{232}},
		{"Clementi Op. 36 No. 1", "", []int{234}},
		{"Брамс Вальс", "", []int{235}},
		{"Inquietude", "", []int{100, 236}},
		{"Inquiétude", "&composer=mendelssohn", []int{236}},
		{"Mozart K 375f", "", []int{237}},
		{"ХТК 1", "", []int{21, 56, 68, 74, 86, 91, 96, 208, 209, 210, 211, 212, 213, 214, 215, 216, 217, 218, 219}},
		{"Bach BWV 848", "", []int{68, 208}},
		{"BWV853", "", []int{210, 211}},
		{"BWV853", "&tonality=Ebm", []int{210}},
		{"BWV853", "&tonality=D%23m", []int{211}},
		{"WTC II", "", nil},
		{"Григ сюита 1", "", []int{18, 49}},
		{"Grieg Suite 2", "", nil},
		{"C# minor Bach", "", []int{74, 86}},
		{"Бах C-Moll", "", []int{21, 163}},
		{"Bach Cis-Moll", "", []int{74, 86}},
		{"Бах C♯ major", "&tonality=C%23", []int{68, 208}},
		{"Бах C♯ major", "&tonality=Db", nil},
		{"Бах ре минор", "&tonality=major", nil},
		{"до♯ минор Бах", "", []int{74, 86}},
		{"Бах прелюдия ре минор", "", []int{56, 175}},
		{"BWV847", "", []int{21}},
		{"Бах Двухголосные инвенции", "&maxPrice=0&complete=true", []int{163, 164, 165, 166, 167, 168, 169, 170, 171, 172, 173}},
		{"Bach Invention No. 8", "&tonality=F", []int{168}},
		{"Инвенция № 13", "&composer=bach", []int{171}},
		{"BWV773", "", []int{163}},
		{"BWV 786", "&level=2", []int{173}},
		{"Инвенция № 1", "&composer=bach", nil},
		{"BWV 849", "", []int{74, 86}},
		{"фуга BWV849", "", []int{74}},
		{"Prelude BWV 849", "", []int{86}},
		{"BWV 84", "", nil},
		{"BWV Anh. 118", "", []int{23}},
		{"J. S. Bach 118", "", nil},
		{"BWVAnh113", "", []int{123}},
		{"BWV 113", "", nil},
		{"BWV Anhang 116", "", []int{124}},
		{"Менуэт соль мажор", "", []int{46, 87, 106, 124}},
		{"Menuett G-Dur", "", []int{46, 87, 106, 124}},
		{"Менуэт соль мажор", "&level=1", []int{106, 124}},
		{"Менуэт фа мажор", "", []int{108, 123, 157}},
		{"Anonymous Minuet in F major", "", []int{123}},
		{"Петцольд BWV Anh. 116", "", nil},
		{"Бах BWV Anh. 113", "", nil},
		{"Musette in D major", "", []int{126}},
		{"Мюзетт Anh.126", "", []int{126}},
		{"Bach BWV Anh. 126", "", nil},
		{"Из тетради Анны Магдалены Бах", "", notebook},
		{"Анна Магдалена", "", notebook},
		{"Anna Magdalena", "", notebook},
		{"Анна Магдалена Бах", "", notebook},
		{"Анна Магдалена", "&composer=bach", []int{177, 178}},
		{"Wilhelm Friedemann Bach", "&maxPrice=0", []int{174, 175, 176}},
		{"Тетрадь Вильгельма Фридемана", "&level=1", []int{174, 175}},
		{"BWV 691", "", []int{178}},
		{"Gib dich zufrieden", "", []int{177}},
		{"Notebook for Anna Magdalena Bach", "&composer=petzold", []int{106, 107}},
		{"Anonymous", "", classicalNumbers(classics, "Неизвестный автор", "")},
		{"Handel", "", handel},
		{"Händel", "", handel},
		{"Гендель", "", handel},
		{"Aylesford Pieces", "&maxPrice=0&complete=true", aylesford},
		{"Эйлсфордские пьесы", "&composer=handel", aylesford},
		{"Handel Menuet I", "", []int{53, 157}},
		{"Handel Air mit Variationen", "", []int{159}},
		{"Гендель Менуэт №2", "&tonality=Fm", []int{158}},
		{"Гендель Увертюра", "&level=3", []int{149}},
		{"Händel Menuet II Trio", sample, []int{125}},
		{"Handel Minuet in D major", sample, []int{77, 125}},
		{"Гендель Менуэт №2", sample, []int{125}},
		{"Гендель Менуэт ре мажор", sample + "&level=1", []int{77}},
		{"Гендель Менуэт ре мажор", sample + "&level=2", []int{125}},
		{"Гендель Менуэт ре мажор", sample + "&arranged=true", nil},
		{"Czerny op821 no1", "", []int{127}},
		{"Черни 8 тактов", "", exercises},
		{"Czerny Op. 821", "&complete=true&maxPrice=0&maxPages=1", exercises},
		{"Черни соч. 821 № 2", "", []int{131}},
		{"Czerny Op821No12", "", []int{141}},
		{"Восьмитактовое упражнение № 19", "&composer=czerny", []int{148}},
		{"Черни соч. 821 № 161", "", nil},
		{"Черни соч. 840 № 1", "", []int{40}},
		{"Черни соч. 840", "&level=2&maxPrice=0", []int{40, 52, 67, 83, 193, 194, 195, 196, 197, 198}},
		{"Czerny op840 no10", "", []int{198}},
		{"Мелодический этюд № 6", "&tonality=Am", []int{194}},
		{"Шопен Этюд фа минор", "&level=3", []int{199, 200}},
		{"Chopin op10 no9", "", []int{199}},
		{"Chopin op25 no2", "", []int{200}},
		{"черные Шопен", "", []int{65}},
		{"Chopin op10 №12", "", []int{33}},
		{"Chopin op. 10 № 1", "", []int{59}},
		{"Chopin op35 IV", "", []int{122}},
		{"Шопен соната 2 часть 4", "", []int{122}},
		{"Шопен Вторая соната четвёртая часть", "", []int{122}},
		{"Шопен Вторая соната вторая часть", "", nil},
		{"Chopin Sonata 2 4th movement", "", []int{122}},
		{"Шопен си-бемоль минор финал", "", []int{122}},
		{"Шопен Bb minor", "", []int{122}},
		{"Шопен B minor", "", []int{27}},
		{"Этюд C major", "", []int{9, 17, 40, 43, 55, 59, 75, 85, 92, 193, 196}},
		{"Шопен Op10No1 C major", "", []int{59}},
		{"Chopin Sonata No. 2 in B♭ minor", "", []int{122}},
		{"Chopin op35 III", "", nil},
		{"Шопен Соната №2 часть 3", "", nil},
		{"Шопен Траурный марш", "", nil},
		{"Chopin Funeral March", "", nil},
		{"Шопен опус 1", "", nil},
		{"Burgmuller op. 100 № 1", "", []int{17}},
		{"Бетховен соч. 13", "", []int{36, 109, 110}},
		{"Патетическая соната I", "", []int{109}},
		{"Патетическая соната II", "", []int{36}},
		{"Патетическая соната 2 часть", "", []int{36}},
		{"Патетическая часть 3", "", []int{110}},
		{"Патетическая соната IV", "", nil},
		{"Соната № 23", "", []int{121}},
		{"Beethoven Sonata No. 23 III", "", []int{121}},
		{"Бетховен Аппассионата 3-я часть", "", []int{121}},
		{"Appassionata op57", "", []int{121}},
		{"Appassionata 3rd movement", "", []int{121}},
		{"Аппассионата часть 2", "", nil},
		{"Beethoven Op. 57 No. 23", "", nil},
		{"Соната № 19", "", []int{73, 111}},
		{"Соната № 19 II", "", []int{111}},
		{"Сонатина 1 часть", "", []int{183}},
		{"Сонатина 3 часть", "", []int{184}},
		{"Кулау соч. 20 № 1", "&maxPrice=0", []int{183, 66, 184}},
		{"Haydn Hob. XVI:27", "", []int{179, 46, 180}},
		{"Гайдн Hob. XVI:28", "", []int{181, 90, 182}},
		{"Beethoven Op. 79", "&complete=true", []int{187, 93, 188}},
		{"Бетховен Соната № 25 III", "", []int{188}},
		{"Сонатина 2-я часть", "", []int{66}},
		{"Beethoven op49 №2 I", "", []int{112}},
		{"Beethoven Op. 10 No. 2", "&maxPrice=0", []int{201, 202, 203}},
		{"Бетховен Соната № 6", "&tonality=Fm", []int{202}},
		{"Бетховен соч. 78", "&tonality=F%23", []int{204, 205}},
		{"Beethoven À Thérèse", "", []int{204, 205}},
		{"Соната № 27", "", []int{206, 207}},
		{"Beethoven op90", "&tonality=E", []int{207}},
		{"Beethoven Sonata No. 1", "", []int{220, 221, 222}},
		{"Бетховен соната № 1", "", []int{220, 221, 222}},
		{"Beethoven Sonata No. 19 Op. 49 No. 1", "", []int{73, 111}},
		{"Бетховен соната № 1 II", "", nil},
		{"Beethoven Op. 10 No. 1", "", []int{223, 224}},
		{"Соната № 5 III", "", []int{224}},
		{"Буря", "", []int{225, 226}},
		{"The Tempest", "&tonality=Bb", []int{226}},
		{"Бетховен соч. 111", "", []int{227}},
		{"WoO55", "", []int{228}},
		{"Бетховен соч. 76", "", []int{229}},
		{"God Save the King", "", []int{230}},
		{"Beethoven WoO78", "", []int{230}},
		{"экспромт 4", "", []int{114, 192}},
		{"Шуберт соч. 142", "&maxPrice=0&complete=true", []int{189, 190, 191, 192}},
		{"Schubert D 935", "&tonality=Fm", []int{189, 192}},
		{"Шуберт D935 № 2", "", []int{190}},
		{"Schubert op142 no3", "", []int{191}},
		{"Beethoven op49", "", []int{73, 87, 111, 112}},
		{"Beethoven op49 №2", "", []int{87, 112}},
		{"Petzold", "&level=1&genre=dance&keys=36-84", []int{106, 107}},
		{"BWV Anh. 114", "", []int{106}},
		{"Петцольд соль минор", "", []int{107}},
		{"Mozart K. 2", "&keys=36-84", []int{108}},
		{"Schubert op90", "", []int{30, 62, 113, 114}},
		{"Chopin op10 №2", "", []int{115}},
		{"Arabesque", "", []int{28, 39}},
		{"K. 309 Mozart", "", []int{25}},
		// Literal title of the complete sonata vs the key of its second movement.
		{"Моцарт Соната до минор", "", []int{185, 71, 186}},
		{"Моцарт Соната до минор", "&tonality=Cm", []int{185, 186}},
		{"Mozart K457 Eb major", "&tonality=Eb", []int{71}},
		{"D899-2 Schubert", "", []int{62}},
		{"Fur Elise", "&ids=" + id(101) + "," + id(13) + "," + id(18) + "&sort=selection", []int{101, 13}},
	} {
		t.Run(tc.query+tc.filters, func(t *testing.T) {
			path := "/api/scores?q=" + url.QueryEscape(tc.query) + tc.filters
			checkCatalogIDs(t, guest, path, tc.want)
		})
	}
}
