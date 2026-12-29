package market

import (
	_ "embed"
	"encoding/json"
	"net/url"
	"regexp"
	"strings"
)

var tonalityCode = regexp.MustCompile(`^[A-G][#b]?m?$`)

//go:embed tonalities.json
var tonalityFile []byte

var demoTonalities = func() map[int]string {
	var keys map[int]string
	if err := json.Unmarshal(tonalityFile, &keys); err != nil {
		panic(err)
	}
	for number, key := range keys {
		if number <= 0 || !tonalityCode.MatchString(key) {
			panic("invalid demo tonality: " + key)
		}
	}
	return keys
}()

// DemoTonality describes this edition only. An arrangement can be transposed.
func DemoTonality(number int) string {
	return demoTonalities[number]
}

func tonalityFilter(params url.Values) (string, error) {
	if !params.Has("tonality") {
		return "", nil
	}
	value := params.Get("tonality")
	if len(params["tonality"]) != 1 || (value != "major" && value != "minor" && !tonalityCode.MatchString(value)) {
		return "", invalid("Выберите тональность или лад из списка")
	}
	return value, nil
}

var tonics = map[string]string{
	"до": "C", "ре": "D", "ми": "E", "фа": "F", "соль": "G", "ля": "A", "си": "B",
	"c": "C", "d": "D", "e": "E", "f": "F", "g": "G", "a": "A", "b": "B", "h": "B",
	"cb": "Cb", "db": "Db", "eb": "Eb", "fb": "Fb", "gb": "Gb", "ab": "Ab", "bb": "Bb",
}

var germanTonics = map[string]string{
	"cis": "C#", "dis": "D#", "eis": "E#", "fis": "F#", "gis": "G#", "ais": "A#", "his": "B#",
	"ces": "Cb", "des": "Db", "es": "Eb", "fes": "Fb", "ges": "Gb", "as": "Ab", "b": "Bb",
}

// Require the capital letter and minor suffix in compact notation. A lone
// A or D is often an article or a catalogue reference, e.g. Schubert D 899.
var compactMinor = regexp.MustCompile(`\b[A-G][#♯b♭]?m\b`)
var keySigns = strings.NewReplacer("♯", "#", "♭", "b")

func compactTonalities(query string) map[string]string {
	codes := map[string]string{}
	for _, code := range compactMinor.FindAllString(query, -1) {
		codes[accidentals.Replace(strings.ToLower(code))] = keySigns.Replace(code)
	}
	return codes
}

// Keep tonic, accidental and mode together. A bare "ре" also occurs in
// "прелюдия", and C minor must never match C-sharp minor.
func tonalityPhrase(words []string, compact map[string]string) (string, int) {
	if len(words) == 0 {
		return "", 0
	}
	// Keep the literal token too, e.g. the German word "Am" in a title.
	if key := compact[words[0]]; key != "" {
		return key, 1
	}
	if len(compact) > 0 && len(words) >= 3 && words[2] == "m" {
		if key := compact[strings.Join(words[:3], " ")]; key != "" {
			return key, 3
		}
	}
	if len(words) < 2 {
		return "", 0
	}
	note := tonics[words[0]]
	// German B-Dur means B-flat major. H-Dur denotes English B major.
	if words[1] == "dur" || words[1] == "moll" {
		if name, ok := germanTonics[words[0]]; ok {
			note = name
		}
	}
	if note == "" {
		return "", 0
	}
	i := 1
	if len(note) == 1 && len(words) >= 3 {
		switch words[i] {
		case "sharp":
			note += "#"
			i++
		case "flat":
			note += "b"
			i++
		}
	}
	switch words[i] {
	case "major", "dur", "мажор", "мажоре":
		return note, i + 1
	case "minor", "moll", "минор", "миноре":
		return note + "m", i + 1
	}
	return "", 0
}
