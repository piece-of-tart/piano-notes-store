//go:build !integration

package media

import (
	"encoding/json"
	"slices"
	"testing"
)

func TestThemeCues(t *testing.T) {
	t.Parallel()
	type cue struct{ Number, Start, End int }
	data, err := readGuideFixture("themeCues")
	if err != nil {
		t.Fatal(err)
	}
	var cues []cue
	if err := json.Unmarshal(data, &cues); err != nil {
		t.Fatal(err)
	}
	byNumber := map[int]cue{}
	for _, c := range cues {
		if _, exists := byNumber[c.Number]; exists {
			t.Fatalf("duplicate theme for edition %d", c.Number)
		}
		byNumber[c.Number] = c
	}
	editions := map[int]Demo{}
	for _, d := range append(Classics(t), Arrangements(t)...) {
		editions[d.Number] = d
	}

	// Count distinct melody attacks, not seconds. Each family starts with
	// its source edition. Grieg moves up two octaves and, in the easiest
	// edition, down a whole tone. Joplin's simplified syncopations move
	// attacks onto the beat but preserve their order.
	var source []int
	for _, w := range []struct {
		number, base, mutopia, intro, phrase, transpose int
	}{
		// Beethoven: eight bars including the pickup.
		{13, 0, 931, 0, 35, 0},
		{101, 13, 931, 0, 35, 0},
		// Chopin: skip the two pickup notes and listen to bars 1–4.
		{16, 0, 468, 2, 8, 0},
		{128, 16, 468, 2, 8, 0},
		// Grieg: four bars after the opening octave, absent in 102.
		{18, 0, 1888, 1, 26, 0},
		{102, 18, 1888, 0, 26, 22},
		{103, 18, 1888, 1, 26, 24},
		// Schumann: hear the upper line above the two interlocking hands.
		{19, 0, 504, 0, 22, 0},
		{129, 19, 504, 0, 22, 0},
		{34, 0, 354, 0, 10, 0},
		{130, 34, 354, 0, 10, 0},
		// Joplin: four bars from the two-note pickup to the next pickup.
		{22, 0, 263, 16, 18, 0},
		{104, 22, 263, 0, 18, 0},
		{105, 22, 263, 16, 18, 0},
	} {
		c, ok := byNumber[w.number]
		if !ok {
			t.Fatalf("missing theme for edition %d", w.number)
		}
		delete(byNumber, w.number)
		d := editions[w.number]
		original := d
		if d.Base != 0 {
			original = editions[d.Base]
		}
		if d.Base != w.base || original.Mutopia != w.mutopia || d.Title != original.Title || d.Composer != original.Composer {
			t.Fatalf("edition %d no longer corresponds to Mutopia %d", w.number, w.mutopia)
		}
		track, err := parseMIDI(d.MIDI)
		if err != nil {
			t.Fatal(err)
		}
		var times, pitches []int
		var soprano map[int]int
		if d.Mutopia == 504 || d.Mutopia == 354 {
			soprano = schumannSoprano(track)
		}
		held := 0
		for _, e := range track.Events {
			// A seek retriggers any overlapping notes, including the bass.
			// Releases exactly at the start do not overlap.
			if e.Type == "noteOff" && e.AtMs <= c.Start {
				held--
			}
			if e.Type != "noteOn" {
				continue
			}
			if e.AtMs < c.Start {
				held++
			}
			if e.Channel != 0 || soprano != nil && soprano[e.AtMs] != e.Note {
				continue
			}
			// Joplin doubles the melody an octave above, with a chord
			// tone in between. The lower copy matches the teaching scores.
			if i := len(times) - 1; i >= 0 && times[i] == e.AtMs {
				pitches[i] = min(pitches[i], e.Note-w.transpose)
			} else {
				times = append(times, e.AtMs)
				pitches = append(pitches, e.Note-w.transpose)
			}
		}
		end := w.intro + w.phrase
		if len(times) <= end {
			t.Fatalf("edition %d: incomplete phrase", w.number)
		}
		if held != 0 || c.Start != times[w.intro] || c.End != times[end] {
			t.Errorf("edition %d: got [%d, %d) with %d notes carried over, want [%d, %d) with none",
				w.number, c.Start, c.End, held, times[w.intro], times[end])
		}
		phrase := pitches[w.intro:end]
		if w.base == 0 {
			source = phrase
		} else if !slices.Equal(phrase, source) {
			t.Errorf("edition %d: melody differs from source %d after transposition", w.number, w.base)
		}
	}
	for n := range byNumber {
		t.Errorf("unverified theme for edition %d", n)
	}
}
