package market

import (
	_ "embed"
	"encoding/json"
	"net/url"
	"regexp"
	"strconv"
	"strings"
)

//go:embed search_aliases.json
var aliasFile []byte

// Resolve catalogue numbers once, without linking the API to the media
// package. An arrangement uses the same work key as its original.
var workAliases = func() string {
	var names map[int][]string
	if err := json.Unmarshal(aliasFile, &names); err != nil {
		panic(err)
	}
	byWork := make(map[string]string, len(names))
	for n, aliases := range names {
		id := DemoScoreID(n)
		byWork[id] = strings.Join(aliases, " ")
	}
	data, err := json.Marshal(byWork)
	if err != nil {
		panic(err)
	}
	return string(data)
}()

// A single suffix belongs to the number (BWV Anh. 117a). An attached
// marker before another number, as in Op10No12, starts a new token.
var searchToken = regexp.MustCompile(`[\pL][\pL\pM]*|[0-9]+[a-z]\b|[0-9]+|№`)
var accidentals = strings.NewReplacer("#", " sharp ", "♯", " sharp ", "♭", " flat ", "диез", " sharp ", "бемоль", " flat ")

// Bach is part of the notebook's title. Adding that surname to each entry
// would falsely credit the entire collection to him in composer searches.
var searchPhrases = strings.NewReplacer(
	" из тетради анны магдалены бах ", " тетрад анны магдалены ",
	" анны магдалены бах ", " анны магдалены ",
	" анна магдалена бах ", " анна магдалена ",
	" notebook for anna magdalena bach ", " anna magdalena notebook ",
	" anna magdalena bach ", " anna magdalena ",
	// Keep initials together. Separate letters also match key signatures
	// and fragments of titles by the other member of the Bach family.
	" c p e bach ", " emanuel bach ",
	" cpe bach ", " emanuel bach ",
	" к ф э бах ", " эмануэль бах ",
	" кфэ бах ", " эмануэль бах ",
	" j s bach ", " sebastian bach ",
	" js bach ", " sebastian bach ",
	" и с бах ", " себастьян бах ",
	" ис бах ", " себастьян бах ",
)

var cataloguePrefix = map[string]string{
	"опус": "op", "ор": "op", "соч": "op", "сочинение": "op", "opus": "op", "op": "op",
	"№": "no", "nr": "no", "no": "no", "n": "no",
	"woo": "woo", "bwv": "bwv", "hwv": "hwv", "k": "k", "kv": "k", "d": "d",
	"anh": "anh", "anhang": "anh", "bwvanh": "bwv anh", "bwvanhang": "bwv anh",
}

func numbered(words []string) string {
	if len(words) >= 2 && words[1][0] >= '0' && words[1][0] <= '9' {
		return cataloguePrefix[words[0]]
	}
	return ""
}

// Do not match the volume of a set against an unrelated movement number.
func volume(words []string) string {
	if len(words) >= 2 {
		switch words[0] {
		case "хтк", "wtc", "сюита", "suite":
			switch words[1] {
			case "1", "i":
				return "i"
			case "2", "ii":
				return "ii"
			}
		}
	}
	return ""
}

var movementNumbers = map[string]string{
	"i": "i", "1": "i", "первая": "i", "first": "i", "1st": "i",
	"ii": "ii", "2": "ii", "вторая": "ii", "second": "ii", "2nd": "ii",
	"iii": "iii", "3": "iii", "третья": "iii", "third": "iii", "3rd": "iii",
	"iv": "iv", "4": "iv", "четвертая": "iv", "четвёртая": "iv", "fourth": "iv", "4th": "iv",
}

// Keep explicit movement labels distinct from sonata and book numbers.
// In "Соната 2 часть 4", the label belongs to the number on its right.
func movement(words []string) (string, int) {
	label := func(word string) bool { return word == "часть" || word == "movement" }
	value, width := words[0], 1
	switch {
	case len(words) >= 2 && label(words[0]):
		value, width = words[1], 2
	case len(words) >= 2 && label(words[1]) && (len(words) == 2 || movementNumbers[words[2]] == ""):
		width = 2
	case len(words) >= 3 && words[1] == "я" && words[2] == "часть":
		width = 3
	case len(words) >= 3 && words[2] == "movement" && value[0] >= '1' && value[0] <= '4':
		// The tokenizer separates the number and suffix in "3rd".
		value, width = words[0]+words[1], 3
	}
	roman := movementNumbers[value]
	if roman == "" || (width == 1 && roman != value) {
		return "", 0
	}
	if width > 1 {
		roman = "часть " + roman
	}
	return roman, width
}

// Separate numbers even when attached to a word. Padding with spaces in
// both query and document keeps BWV 84 from matching BWV 847. Keep an
// explicit catalogue prefix with its number, e.g. Op. 1 vs Op. 10 No. 1.
// Each term may also match a verified edition key, independently of the
// title (a movement can have a different key from the complete sonata).
func searchTerms(q string) ([]string, []string) {
	if q == "" {
		return []string{}, []string{}
	}
	compact := compactTonalities(q)
	words := searchToken.FindAllString(accidentals.Replace(strings.ToLower(q)), -1)
	if len(words) == 0 {
		// Punctuation alone (including SQL wildcards) never means "all".
		return []string{q}, []string{""}
	}
	if len(words) >= 2 {
		words = strings.Fields(searchPhrases.Replace(" " + strings.Join(words, " ") + " "))
	}
	terms := make([]string, 0, len(words))
	tones := make([]string, 0, len(words))
	for len(words) > 0 {
		n := 1
		term, tone := words[0], ""
		if words[0] == "bwv" && numbered(words[1:]) == "anh" {
			// BWV Anh. 113 and BWV 113 refer to different works.
			words[1], n = "anh", 3
		} else if (term == "соната" || term == "sonata") && numbered(words[1:]) == "no" {
			// Sonata No. 1 must not match Sonata No. 19, Op. 49 No. 1.
			words[1], n = "no", 3
		} else if book := volume(words); book != "" {
			words[1], n = book, 2
		} else if prefix := numbered(words); prefix != "" {
			words[0], n = prefix, 2
			// A sonata number and a piece within an opus may differ.
			if (prefix == "op" || prefix == "d") && numbered(words[2:]) == "no" {
				words[2], n = "no", 4
			}
		} else if key, width := tonalityPhrase(words, compact); width > 0 {
			if last := len(terms) - 1; last >= 0 && (terms[last] == "в" || terms[last] == "in") {
				terms, tones = terms[:last], tones[:last]
			}
			tone, n = key, width
		} else if roman, width := movement(words); width > 0 {
			terms = append(terms, " "+roman+" ")
			tones = append(tones, "")
			words = words[width:]
			continue
		}
		if n > 1 || tone != "" || (term[0] >= '0' && term[0] <= '9') {
			term = " " + strings.Join(words[:n], " ") + " "
		}
		terms = append(terms, term)
		tones = append(tones, tone)
		words = words[n:]
	}
	return terms, tones
}

// PostgreSQL's built-in normalization is available without an extension.
// Remove accents and diaereses, keeping the breve of й. translate handles
// Cyrillic even with C collation. Only fixed SQL expressions enter here.
func foldSearchSQL(expression string) string {
	return `normalize(lower(translate(regexp_replace(normalize(` + expression + `, NFD),
		U&'[\0300-\0305\0307-\036F]', '', 'g'),
		'АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯØøŁł',
		'абвгдежзийклмнопрстуфхцчшщъыьэюяooll')), NFC)`
}

func searchDocumentSQL() string {
	fields := foldSearchSQL(`' '||s.title||' '||s.composer||' '||s.arranger||' '||
		COALESCE($8::jsonb ->> COALESCE(w.arrangement_of,w.id),'')||' '`)
	fields = `regexp_replace(regexp_replace(` + fields + `, '[#♯]|диез', ' sharp ', 'g'), '♭|бемоль', ' flat ', 'g')`
	fields = `regexp_replace(replace(` + fields + `, '№',' no '), '([0-9]+[a-z]\M|[0-9]+)', ' \1 ', 'g')`
	fields = `regexp_replace(` + fields + `, '[[:space:][:punct:]]+',' ','g')`
	fields = `regexp_replace(regexp_replace(` + fields + `, ' (хтк|wtc|сюита|suite) 1 ', ' \1 i ', 'g'),
		' (хтк|wtc|сюита|suite) 2 ', ' \1 ii ', 'g')`
	fields = `regexp_replace(` + fields + `, ' (опус|ор|соч|сочинение|opus) ', ' op ', 'g')`
	fields = `regexp_replace(` + fields + `, ' bwv ?anh(ang)? ', ' bwv anh ', 'g')`
	return `replace(replace(` + fields + `, ' nr ', ' no '), ' kv ', ' k ')`
}

// Match every term against the combined public fields of one edition.
// All user input stays in parameters. The regular expressions are fixed.
// OFFSET 0 prevents the planner from inlining the document normalization
// into the per-term comparison. A bare Roman numeral may be part of an
// alias. For an explicit movement, only use Roman numerals from the title:
// an alias such as "Sonatine I" can belong to the second movement.
var searchFilter = `
	AND (cardinality($3::text[])=0 OR NOT EXISTS (
		SELECT 1 FROM (
			SELECT ` + searchDocumentSQL() + ` AS document
			OFFSET 0
		) fields CROSS JOIN unnest($3::text[], $16::text[]) AS words(term,tone)
		WHERE (words.tone='' OR words.tone<>s.tonality) AND CASE words.term
			WHEN ' часть i '   THEN s.title !~* '\mi\M'   AND fields.document !~ ' ((часть|movement) 1|1 (я )?часть|первая часть|1 (st )?movement|first movement) '
			WHEN ' часть ii '  THEN s.title !~* '\mii\M'  AND fields.document !~ ' ((часть|movement) 2|2 (я )?часть|вторая часть|2 (nd )?movement|second movement) '
			WHEN ' часть iii ' THEN s.title !~* '\miii\M' AND fields.document !~ ' ((часть|movement) 3|3 (я )?часть|третья часть|3 (rd )?movement|third movement) '
			WHEN ' часть iv '  THEN s.title !~* '\miv\M'  AND fields.document !~ ' ((часть|movement) 4|4 (я )?часть|четвертая часть|4 (th )?movement|fourth movement) '
			ELSE COALESCE(strpos(fields.document,NULLIF(` + foldSearchSQL("words.term") + `,'')),0)=0
		END
	))`

var keyboardQuery = regexp.MustCompile(`^([0-9]{1,3})-([0-9]{1,3})$`)

func keyboardFilter(params url.Values) (int, int, error) {
	if !params.Has("keys") {
		return -1, -1, nil
	}
	match := keyboardQuery.FindStringSubmatch(params.Get("keys"))
	if len(params["keys"]) != 1 || match == nil {
		return 0, 0, invalid("Укажите диапазон клавиш, например 36-96")
	}
	low, _ := strconv.Atoi(match[1])
	high, _ := strconv.Atoi(match[2])
	if low >= high || high > 127 {
		return 0, 0, invalid("Выберите нижнюю и верхнюю клавиши от 0 до 127")
	}
	return low, high, nil
}
