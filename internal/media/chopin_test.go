//go:build !integration

package media

import (
	"crypto/sha256"
	"fmt"
	"io/fs"
	"maps"
	"slices"
	"testing"
)

func TestChopinPrelude(t *testing.T) {
	t.Parallel()
	// This interpretation follows the pickup, tempo and stave assignments
	// of a particular engraving. Recheck all three on a source replacement.
	source := func(ext, checksum string) []byte {
		t.Helper()
		data, err := fs.ReadFile(demos, "classical/16."+ext)
		if err != nil || fmt.Sprintf("%x", sha256.Sum256(data)) != checksum {
			t.Fatalf("recheck the Chopin prelude against the new %s: %v", ext, err)
		}
		return data
	}
	source("pdf", "54014f0c8e86d4196728dbdfdbdaed9a0e23c5868525c39590ac673f8c82f7f7")
	midi := source("mid", "c1d7e05aa4e6e2baeec2e9108402a969c16d5df302b82fd66d110634697f2e3b")
	raw, err := parseMIDI(midi)
	if err != nil || raw.DurationMs != 108214 {
		t.Fatal(raw.DurationMs, err)
	}
	in := Result{Full: boundedTrack(raw, raw.DurationMs), Preview: boundedTrack(raw, raw.DurationMs/4)}
	before, sample := slices.Clone(in.Full.Events), slices.Clone(in.Preview.Events)
	out := PerformClassical(468, in)
	if !slices.Equal(in.Full.Events, before) || !slices.Equal(in.Preview.Events, sample) ||
		len(out.Full.Events) != len(before) || out.Full.DurationMs != raw.DurationMs ||
		out.Preview.DurationMs != in.Preview.DurationMs ||
		!slices.Equal(out.Preview.Events, boundedTrack(out.Full, in.Preview.DurationMs).Events) {
		t.Fatal("source mutated, timeline changed or preview inconsistent with full performance")
	}

	var counts [2]int
	melody := map[int]int{}
	chords := map[int]map[int]int{}
	levels := map[int]bool{}
	for i, e := range out.Full.Events {
		original := before[i]
		if e.Type == "noteOn" {
			if original.Velocity != 90 || e.Velocity < 20 || e.Velocity > 100 || e.Channel < 0 || e.Channel > 1 {
				t.Fatalf("invalid attack %v from %v", e, original)
			}
			original.Velocity = e.Velocity
			counts[e.Channel]++
			levels[e.Velocity] = true
			if e.Channel == 0 {
				melody[e.AtMs] = e.Velocity
			} else {
				if chords[e.AtMs] == nil {
					chords[e.AtMs] = map[int]int{}
				}
				chords[e.AtMs][e.Note] = e.Velocity
			}
		}
		if original != e {
			t.Fatalf("changed more than attack strength at event %d", i)
		}
	}
	if counts != [2]int{79, 521} || len(melody) != 79 || len(chords) != 173 || len(levels) < 40 {
		t.Fatalf("unexpected staves %v, onsets %d/%d or dynamic levels %d", counts, len(melody), len(chords), len(levels))
	}
	wide := map[int]int{}
	for at, chord := range chords {
		if lead := melody[at]; lead != 0 && lead-slices.Max(slices.Collect(maps.Values(chord))) < 8 {
			t.Errorf("accompaniment masks the melodic attack at %d", at)
		}
		notes := slices.Collect(maps.Keys(chord))
		if span := slices.Max(notes) - slices.Min(notes); span > 12 {
			wide[at] = span
		}
	}
	// Channels represent printed staves. The final three chords can
	// require redistribution between the hands at the keyboard.
	if !maps.Equal(wide, map[int]int{99643: 24, 101786: 24, 103929: 31}) {
		t.Errorf("recheck the span of the lower stave: %v", wide)
	}
	// The chromatically changing middle voice in bar 4 stands out on
	// arrival, then recedes. Grace notes must be lighter than resolutions.
	if chords[16071][55] <= chords[16607][55] || chords[16071][55] <= chords[16071][62] ||
		melody[47020] >= melody[47143] || melody[81306] >= melody[81429] {
		t.Error("inner voice or grace notes lost their shaping")
	}
	if melody[70714] < 90 || melody[70714] != slices.Max(slices.Collect(maps.Values(melody))) ||
		melody[103929] >= 40 || melody[103929] >= melody[95357] {
		t.Error("expected a forte peak in bar 17 and a pianissimo final chord")
	}
}
