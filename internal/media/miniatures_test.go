//go:build !integration

package media

import (
	"encoding/json"
	"slices"
	"testing"
)

func TestMiniatureDynamics(t *testing.T) {
	t.Parallel()
	// Attacks per stave, counted in the corresponding engravings.
	want := map[int][2]int{
		53: {94, 49}, 106: {129, 75}, 107: {118, 81}, 108: {85, 45},
		123: {159, 100}, 124: {166, 144}, 125: {194, 92}, 126: {91, 80}, 127: {121, 31},
	}
	for _, d := range Classics(t) {
		counts, ok := want[d.Number]
		if !ok {
			continue
		}
		raw, err := parseMIDI(d.MIDI)
		if err != nil {
			t.Fatal(err)
		}
		in := Result{Full: boundedTrack(raw, raw.DurationMs), Preview: boundedTrack(raw, raw.DurationMs/4)}
		before := slices.Clone(in.Full.Events)
		out := PerformClassical(d.Mutopia, in)
		if !slices.Equal(before, in.Full.Events) || len(before) != len(out.Full.Events) ||
			out.Full.DurationMs != raw.DurationMs || out.Preview.DurationMs != in.Preview.DurationMs ||
			!slices.Equal(out.Preview.Events, boundedTrack(out.Full, in.Preview.DurationMs).Events) {
			t.Fatalf("%d: source, timeline or preview changed", d.Number)
		}
		var attacks [2]int
		levels := map[int]bool{}
		for i, e := range out.Full.Events {
			old := before[i]
			if e.Type == "noteOn" {
				if e.Channel < 0 || e.Channel > 1 || e.Velocity < 25 || e.Velocity > 100 {
					t.Fatalf("%d: attack outside piano range %+v", d.Number, e)
				}
				levels[e.Velocity] = true
				attacks[e.Channel]++
				old.Velocity = e.Velocity
			}
			if old != e {
				t.Fatalf("%d: non-dynamic change at event %d", d.Number, i)
			}
		}
		if attacks != counts || len(levels) < 15 {
			t.Errorf("%d: attacks %v, want %v, dynamic levels %d", d.Number, attacks, counts, len(levels))
		}
		delete(want, d.Number)
	}
	if len(want) != 0 {
		t.Errorf("missing editions %v", want)
	}
}

// These five editions have a constant quarter-note pulse. A displayed
// exercise must start and finish on an actual, clean downbeat in the MIDI.
func TestMiniatureLessons(t *testing.T) {
	t.Parallel()
	data, err := readGuideFixture("miniatures")
	if err != nil {
		t.Fatal(err)
	}
	var lessons []struct {
		Number, DurationMs, Beats, BPM int
		Steps                          []struct{ From, To int }
	}
	if err := json.Unmarshal(data, &lessons); err != nil {
		t.Fatal(err)
	}
	pieces := map[int]Demo{}
	for _, d := range Classics(t) {
		if d.Number >= 123 && d.Number <= 127 {
			pieces[d.Number] = d
		}
	}
	for _, lesson := range lessons {
		n := lesson.Number
		piece, ok := pieces[n]
		if !ok || len(lesson.Steps) != 2 || lesson.BPM <= 0 || lesson.Beats <= 0 {
			t.Fatalf("check lessons for %d", n)
		}
		delete(pieces, n)
		raw, err := parseMIDI(piece.MIDI)
		if err != nil || raw.DurationMs != lesson.DurationMs {
			t.Fatalf("%d: duration %d, err %v", n, raw.DurationMs, err)
		}
		micros := (60_000_000 + lesson.BPM/2) / lesson.BPM
		last := 0
		for _, step := range lesson.Steps {
			if step.From <= last || step.To <= step.From {
				t.Fatalf("%d: invalid bars %+v", n, step)
			}
			last = step.To
			for _, bar := range []int{step.From, step.To + 1} {
				at := ((bar-1)*lesson.Beats*micros + 500) / 1000
				held := 0
				var onset [2]bool
				for _, e := range raw.Events {
					if e.AtMs > at {
						break
					}
					switch e.Type {
					case "noteOff":
						held--
					case "noteOn":
						if e.AtMs == at {
							onset[e.Channel] = true
						} else {
							held++
						}
					}
				}
				if !onset[0] || !onset[1] || held != 0 {
					t.Errorf("%d bar %d (%dms): attacks %v, held %d", n, bar, at, onset, held)
				}
			}
		}
	}
	if len(pieces) > 0 {
		t.Errorf("missing guides for %d editions", len(pieces))
	}
}
