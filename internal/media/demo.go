package media

import (
	"embed"
	"encoding/json"
	"fmt"
)

//go:embed scores/*.pdf scores/*.mid scores/catalog.json
//go:embed classical/*.pdf classical/*.mid classical/catalog.json
//go:embed arrangements/*.pdf arrangements/*.mid arrangements/catalog.json
var demos embed.FS

type Demo struct {
	Number    int    `json:"number"`
	Base      int    `json:"base"`
	Arranger  string `json:"arranger"`
	Excerpt   bool   `json:"excerpt"`
	Title     string `json:"title"`
	Composer  string `json:"composer"`
	Level     int    `json:"level"`
	Mutopia   int    `json:"mutopia"`
	Source    string `json:"source"`
	PDF, MIDI []byte
}

// Only the original pilot pieces follow the 32-bar form used by PerformDemo.
func Demos() []Demo { return loadScores("scores") }

// Classics pairs each public-domain edition with its own performance.
func Classics() []Demo { return loadScores("classical") }

func Arrangements() []Demo { return loadScores("arrangements") }

func loadScores(dir string) []Demo {
	file := func(path string) []byte {
		b, err := demos.ReadFile(path)
		if err != nil {
			panic(err)
		}
		return b
	}
	var pieces []Demo
	if err := json.Unmarshal(file(dir+"/catalog.json"), &pieces); err != nil {
		panic(err)
	}
	for i := range pieces {
		// The original generator numbers scores by position. New editions
		// keep explicit numbers so reordering never changes a saved link.
		if dir == "scores" {
			pieces[i].Number = i + 1
		}
		name := fmt.Sprintf("%s/%02d", dir, pieces[i].Number)
		pieces[i].PDF = file(name + ".pdf")
		pieces[i].MIDI = file(name + ".mid")
	}
	return pieces
}
