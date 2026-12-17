package editorial

import "encoding/json"

// The browser and PostgreSQL use case-sensitive JSON keys. encoding/json
// alone permits both "editions" and "Editions", even in the same object.
// Reject ambiguous or duplicate keys before retaining the original document.
func canonicalFields(d *json.Decoder, depth int) bool {
	if depth > 12 {
		return false
	}
	tok, err := d.Token()
	if err != nil || tok == nil {
		return false
	}
	switch tok {
	case json.Delim('{'):
		keys := map[string]bool{}
		for d.More() {
			value, err := d.Token()
			key, ok := value.(string)
			if err != nil || !ok || keys[key] || !knownField(key) {
				return false
			}
			keys[key] = true
			if !canonicalFields(d, depth+1) {
				return false
			}
		}
	case json.Delim('['):
		for d.More() {
			if !canonicalFields(d, depth+1) {
				return false
			}
		}
	default:
		return true
	}
	_, err = d.Token()
	return err == nil
}

func knownField(key string) bool {
	switch key {
	case "alt", "bars", "beatsPerBar", "bpm", "caption", "category", "clips", "collection",
		"comparison", "description", "directions", "edition", "editions", "end", "heading", "intro", "journal",
		"key", "label", "lead", "linkLabel", "listen", "listening", "movements", "name", "numbers", "pick",
		"pulse", "question", "sections", "source", "start", "text", "title", "url":
		return true
	}
	return false
}
