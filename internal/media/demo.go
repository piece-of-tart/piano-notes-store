package media

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
)

// Demo is a seed edition. Number is stable across releases and Price is in kopecks.
type Demo struct {
	Number    int    `json:"number"`
	Base      int    `json:"base"`
	Arranger  string `json:"arranger"`
	Excerpt   bool   `json:"excerpt"`
	Title     string `json:"title"`
	Composer  string `json:"composer"`
	Level     int    `json:"level"`
	Price     int    `json:"price"`
	Mutopia   int    `json:"mutopia"`
	Source    string `json:"source"`
	PDF, MIDI []byte `json:"-"`
}

// LoadEditions reads the three catalogs only when seeding. Validate the entire
// set before publication so a missing file cannot leave a partial catalog.
func LoadEditions(root string) (originals, classics, arrangements []Demo, err error) {
	numbers := make(map[int]string)
	for _, group := range []struct {
		dir string
		dst *[]Demo
	}{
		{"scores", &originals},
		{"classical", &classics},
		{"arrangements", &arrangements},
	} {
		pieces, err := loadScores(root, group.dir)
		if err != nil {
			return nil, nil, nil, err
		}
		for _, d := range pieces {
			if prev := numbers[d.Number]; prev != "" {
				return nil, nil, nil, fmt.Errorf("%s: duplicate edition %d in %s and %s", root, d.Number, prev, group.dir)
			}
			if group.dir == "arrangements" && numbers[d.Base] != "classical" {
				return nil, nil, nil, fmt.Errorf("%s: arrangement %d references unknown classical edition %d", root, d.Number, d.Base)
			}
			numbers[d.Number] = group.dir
		}
		*group.dst = pieces
	}
	return originals, classics, arrangements, nil
}

func loadScores(root, dir string) ([]Demo, error) {
	path := filepath.Join(root, dir, "catalog.json")
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var pieces []Demo
	if err := json.Unmarshal(data, &pieces); err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	if len(pieces) == 0 {
		return nil, fmt.Errorf("%s: empty catalog", path)
	}
	for i := range pieces {
		d := &pieces[i]
		if d.Number < 1 || d.Title == "" || d.Composer == "" || d.Level < 1 || d.Level > 3 {
			return nil, fmt.Errorf("%s: invalid metadata at entry %d", path, i+1)
		}
		// The original generator and page cues number paid scores by position.
		if dir == "scores" && (d.Number != i+1 || d.Price <= 0) {
			return nil, fmt.Errorf("%s: incorrect number or price at entry %d", path, i+1)
		}
		name := filepath.Join(root, dir, fmt.Sprintf("%02d", d.Number))
		if d.PDF, err = os.ReadFile(name + ".pdf"); err != nil {
			return nil, err
		}
		if d.MIDI, err = os.ReadFile(name + ".mid"); err != nil {
			return nil, err
		}
	}
	return pieces, nil
}
