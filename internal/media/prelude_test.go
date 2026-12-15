//go:build !integration

package media

import (
	"encoding/json"
	"testing"
)

// The listening guide and the two A-B exercises follow the score's bars,
// including its one-quarter pickup. Validate against exact MIDI attacks,
// not the displayed mm:ss duration or an assumed constant tempo.
func TestPreludePractice(t *testing.T) {
	t.Parallel()
	var guides []struct {
		Number, DurationMs, BPM int
		Starts, Climax          []int
		Meter                   string
	}
	data, err := readGuideFixture("prelude")
	if err != nil {
		t.Fatal(err)
	}
	if err = json.Unmarshal(data, &guides); err != nil {
		t.Fatal(err)
	}
	seen := map[int]bool{}
	for _, g := range guides {
		if seen[g.Number] || g.Number != 16 && g.Number != 128 || len(g.Starts) != 5 || len(g.Climax) != 2 {
			t.Fatalf("invalid guide %+v", g)
		}
		seen[g.Number] = true
		var track Track
		for _, d := range append(Classics(t), Arrangements(t)...) {
			if d.Number != g.Number {
				continue
			}
			raw, err := parseMIDI(d.MIDI)
			if err != nil {
				t.Fatal(err)
			}
			track = PerformClassical(d.Mutopia, Result{Full: raw}).Full
		}
		if g.DurationMs != track.DurationMs {
			t.Fatalf("guide %d duration %d, MIDI %d", g.Number, g.DurationMs, track.DurationMs)
		}
		easy := g.Number == 128
		meter, beat, attacks := "2/2", 56, [2]int{79, 521}
		if easy {
			meter, beat, attacks = "4/4", 52, [2]int{74, 43}
		}
		if g.Meter != meter || g.BPM != beat {
			t.Errorf("meter or tempo %d", g.Number)
		}
		var hits, down [2]int
		bass := map[int]int{}
		melody := map[int]bool{}
		for _, e := range track.Events {
			if e.Type != "noteOn" && e.Type != "noteOff" {
				continue
			}
			if e.Type == "noteOff" {
				down[e.Channel]--
				continue
			}
			hits[e.Channel]++
			down[e.Channel]++
			if easy && down[e.Channel] > 1 {
				t.Errorf("two simultaneous notes on hand %d at %d", e.Channel, e.AtMs)
			}
			if e.Channel == 0 {
				melody[e.AtMs] = true
			} else if v := bass[e.AtMs]; v == 0 || v > e.Note {
				bass[e.AtMs] = e.Note
			}
		}
		if hits != attacks || down != [2]int{} {
			t.Errorf("guide %d, attacks %v, held %v", g.Number, hits, down)
		}
		for i, key := range []int{55, 54, 53, 52} {
			count := 0
			for ms, n := range bass {
				if ms >= g.Starts[i] && ms < g.Starts[i+1] {
					if n != key {
						t.Errorf("unexpected bass note %d at %d", n, ms)
					}
					count++
				}
			}
			if bass[g.Starts[i]] != key || (easy && count != 1) || (!easy && count != 8) {
				t.Errorf("guide %d, bar %d, wrong bass line (%d attacks)", g.Number, i+1, count)
			}
		}
		for _, ms := range append(g.Starts, g.Climax...) {
			if !melody[ms] || bass[ms] == 0 {
				t.Errorf("guide %d at %d does not coincide with both staves", g.Number, ms)
			}
		}
	}
	if len(seen) != 2 {
		t.Fatal("missing prelude guide")
	}
}
