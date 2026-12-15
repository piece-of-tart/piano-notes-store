//go:build !integration

package media

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"slices"
	"testing"
)

// The enlarged view uses hand-checked rectangles on page one. Recheck the
// engraving and the duet loop together before accepting a new PDF at this ID.
func TestMinuetOpeningBars(t *testing.T) {
	t.Parallel()
	hashes := map[int]string{
		106: "6b34ba44122d9694156a113c749eee0bf3232f54ead431a44be6f2a1b6f32c8b",
		107: "77f284dc8d5e6b79f5ea93c37fb3df9b97e7dafe708a7c4d527ed53486275525",
		108: "921e441748a0b1a6e290508c76e054efc50d53f86611fb7815597d926fa76323",
		123: "aafdce6a00ee160f09d661ba711bf3a5c7ab2fe8ff7e21b245031e5b71277d86",
		124: "a1606be224bd4264cdab8161ef7aeff1be72fae284cce83bbf89c3972ac85ca8",
	}
	data, err := readGuideFixture("duets")
	if err != nil {
		t.Fatal(err)
	}
	var duets []struct {
		Number, BPM int
		FirstBars   []int
	}
	if err := json.Unmarshal(data, &duets); err != nil {
		t.Fatal(err)
	}
	editions := map[int]Demo{}
	for _, d := range Classics(t) {
		editions[d.Number] = d
	}
	for _, duet := range duets {
		d := editions[duet.Number]
		t.Run(fmt.Sprint(duet.Number), func(t *testing.T) {
			if fmt.Sprintf("%x", sha256.Sum256(d.PDF)) != hashes[duet.Number] {
				t.Fatal("PDF changed, recheck page-one crop and bar lines")
			}
			delete(hashes, duet.Number)
			if duet.BPM <= 0 || !slices.Equal(duet.FirstBars, []int{1, 5, 3}) {
				t.Fatal("expected a fixed tempo, both opening phrases and the transition between them")
			}
			track, err := parseMIDI(d.MIDI)
			if err != nil {
				t.Fatal(err)
			}
			// Compute from the absolute MIDI beat just like the reader. Each
			// fourth bar cues the player. The next downbeat is excluded.
			micros := (60_000_000 + duet.BPM/2) / duet.BPM
			for _, first := range duet.FirstBars {
				for bar := first; bar <= first+4; bar++ {
					start := ((bar-1)*3*micros + 500) / 1000
					var onset [2]bool
					held := 0
					for _, e := range track.Events {
						if e.AtMs > start {
							break
						}
						switch e.Type {
						case "noteOn":
							if e.AtMs < start {
								held++
							} else if e.Channel < len(onset) {
								onset[e.Channel] = true
							}
						case "noteOff":
							held--
						}
					}
					if !onset[0] || !onset[1] {
						t.Errorf("bar %d at %d ms: expected both hands on the downbeat, got %v", bar, start, onset)
					}
					if (bar == first || bar == first+4) && held != 0 {
						t.Errorf("bar %d at %d ms: %d notes cross the loop boundary", bar, start, held)
					}
				}
			}
		})
	}
	for n := range hashes {
		t.Errorf("missing exercise edition %d", n)
	}
}
