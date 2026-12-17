package market

import (
	"slices"
)

func validGenre(tag string) bool {
	switch tag {
	case "classical", "waltz", "dance", "study", "prelude", "sonata", "ragtime",
		"minimalism", "horror", "calm", "lyrical", "dramatic", "bright", "energetic":
		return true
	}
	return false
}

func publicationGenres(tags []string) ([]string, error) {
	// Omitted fields from older clients preserve tags on edits. A single
	// empty multipart field explicitly clears the selection.
	if len(tags) == 1 && tags[0] == "" {
		return []string{}, nil
	}
	if len(tags) > 5 {
		return nil, invalid("Выберите до пяти жанров и настроений")
	}
	for i, tag := range tags {
		if !validGenre(tag) || slices.Contains(tags[:i], tag) {
			return nil, invalid("Выберите жанры и настроения из списка без повторов")
		}
	}
	return tags, nil
}
