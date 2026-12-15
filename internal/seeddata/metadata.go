// Package seeddata reads the editorial metadata of the optional demo pack.
package seeddata

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"slices"
)

type Metadata struct {
	Covers     map[int]int
	Genres     map[int][]string
	Tonalities map[int]string
}

func Load(root string) (Metadata, error) {
	var m Metadata
	for _, file := range []struct {
		name  string
		value any
	}{
		{"covers.json", &m.Covers}, {"genres.json", &m.Genres}, {"tonalities.json", &m.Tonalities},
	} {
		data, err := os.ReadFile(filepath.Join(root, file.name))
		if err != nil {
			return Metadata{}, err
		}
		if err = json.Unmarshal(data, file.value); err != nil {
			return Metadata{}, fmt.Errorf("%s: %w", file.name, err)
		}
	}
	return m, nil
}

func (m Metadata) Cover(number int) int {
	if id, ok := m.Covers[number]; ok {
		return id
	}
	return (number-1)%12 + 1
}
func (m Metadata) Tags(number int) []string { return slices.Clone(m.Genres[number]) }
