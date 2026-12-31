//go:build !integration

package media

import (
	"slices"
	"testing"
)

func TestClassicalVoicing(t *testing.T) {
	t.Parallel()
	total, originalEditions, originalAttacks := 0, 0, 0
	for _, d := range Classics(t) {
		raw, err := parseMIDI(d.MIDI)
		if err != nil {
			t.Fatal(err)
		}
		in := Result{Full: boundedTrack(raw, raw.DurationMs), Preview: boundedTrack(raw, min(30000, raw.DurationMs/4))}
		source, preview := slices.Clone(in.Full.Events), slices.Clone(in.Preview.Events)
		_, profiled := voicingProfiles[d.Mutopia]
		if !profiled && hasHandVoicing(d.Mutopia) {
			continue // existing interpretations have their own tests
		}
		out := PerformClassical(d.Mutopia, in)
		if !profiled {
			if !slices.Equal(out.Full.Events, source) || !slices.Equal(out.Preview.Events, preview) {
				t.Errorf("%d: unlisted export was revoiced", d.Number)
			}
			continue
		}
		total++
		if d.Number <= 148 {
			originalEditions++
		}
		if !slices.Equal(source, in.Full.Events) || !slices.Equal(preview, in.Preview.Events) ||
			len(out.Full.Events) != len(source) || out.Full.DurationMs != raw.DurationMs ||
			out.Preview.DurationMs != in.Preview.DurationMs ||
			!slices.Equal(out.Preview.Events, boundedTrack(out.Full, in.Preview.DurationMs).Events) {
			t.Fatalf("%d: source, duration or preview changed", d.Number)
		}
		if again := PerformClassical(d.Mutopia, out); !slices.Equal(again.Full.Events, out.Full.Events) {
			t.Fatalf("%d: double processing changed dynamics", d.Number)
		}
		original := 0
		levels, layers := map[int]bool{}, map[int]bool{}
		for i, e := range out.Full.Events {
			old := source[i]
			if e.Type == "noteOn" {
				if d.Number <= 148 {
					originalAttacks++
				}
				if original != 0 && original != old.Velocity {
					t.Fatalf("%d: source now has its own dynamics", d.Number)
				}
				original = old.Velocity
				if e.Velocity < 25 || e.Velocity > 99 {
					t.Fatalf("%d: velocity %d at %d ms", d.Number, e.Velocity, e.AtMs)
				}
				levels[e.Velocity] = true
				// Nearest Salamander layer in this range, ties down (player/keys.ts).
				layers[(e.Velocity+7)/16] = true
				old.Velocity = e.Velocity
			}
			if e != old {
				t.Fatalf("%d: non-dynamic change at event %d", d.Number, i)
			}
		}
		if len(levels) < 15 || len(layers) < 3 {
			t.Errorf("%d: %d attack levels and %d sample layers", d.Number, len(levels), len(layers))
		}
	}
	if total != len(voicingProfiles) {
		t.Errorf("covered %d of %d profiles", total, len(voicingProfiles))
	}
	if originalEditions != 68 || originalAttacks != 77267 {
		t.Errorf("through edition 148, covered %d editions and %d attacks", originalEditions, originalAttacks)
	}
}

func hasHandVoicing(mutopia int) bool {
	_, miniature := miniatures[mutopia]
	return miniature || slices.Contains([]int{468, 504, 354, 937, 1727}, mutopia)
}

func TestClassicalVoicingOptIn(t *testing.T) {
	t.Parallel()
	track := Track{DurationMs: 2000, Events: []Event{
		{Type: "noteOn", Note: 72, Velocity: 90},
		{Type: "noteOn", Note: 48, Channel: 1, Velocity: 90},
	}}
	for _, mutopia := range []int{0, 999999, 1778} {
		if mutopia == 1778 {
			track.Events[1].Velocity-- // even one authored difference matters
		}
		source := slices.Clone(track.Events)
		out := PerformClassical(mutopia, Result{Full: track})
		if !slices.Equal(out.Full.Events, source) {
			t.Errorf("unexpected dynamics for Mutopia %d", mutopia)
		}
	}
}

func TestVoicingHeldMelody(t *testing.T) {
	t.Parallel()
	// Both upper voices are in use. At 1 s the lower note is played before
	// the release of the original melody in file order, but on the same beat.
	track := Track{DurationMs: 5000, Events: []Event{
		{Type: "noteOn", Note: 60, Channel: 2, Velocity: 127},
		{Type: "noteOn", Note: 72, Channel: 1, Velocity: 127},
		{Type: "noteOn", Note: 48, Channel: 3, Velocity: 127},
		{Type: "noteOn", Note: 62, Channel: 2, Velocity: 127, AtMs: 500},
		{Type: "noteOn", Note: 67, Channel: 2, Velocity: 127, AtMs: 1000},
		{Type: "noteOff", Note: 72, Channel: 1, AtMs: 1000},
	}}
	e := PerformClassical(1192, Result{Full: track}).Full.Events
	if e[0].Velocity >= e[2].Velocity || e[2].Velocity >= e[1].Velocity ||
		e[3].Velocity >= e[4].Velocity || e[3].Velocity >= e[1].Velocity {
		t.Fatalf("check balance of melody, bass and inner voices: %+v", e)
	}
}

func TestRagtimePulse(t *testing.T) {
	t.Parallel()
	// Maple Leaf Rag has a 500 ms quarter. Give the displaced melody a
	// small accent while the accompaniment keeps its weight.
	var events []Event
	for _, at := range []int{0, 250, 500} {
		for channel, note := range []int{72, 48} {
			events = append(events, Event{Type: "noteOn", Note: note, Channel: channel, Velocity: 90, AtMs: at})
		}
		for channel, note := range []int{72, 48} {
			events = append(events, Event{Type: "noteOff", Note: note, Channel: channel, AtMs: at + 200})
		}
	}
	// A distant final attack keeps the test figure outside the closing phrase.
	events = append(events, Event{Type: "noteOn", Note: 72, Velocity: 90, AtMs: 3000})
	played := PerformClassical(23, Result{Full: Track{DurationMs: 4000, Events: events}}).Full.Events
	if played[4].Velocity <= played[0].Velocity || played[5].Velocity != played[1].Velocity {
		t.Errorf("on-beat levels %d/%d, off-beat %d/%d", played[0].Velocity, played[1].Velocity, played[4].Velocity, played[5].Velocity)
	}
}

func TestVoicingCharacter(t *testing.T) {
	t.Parallel()
	peak := func(track Track, start, end int) int {
		v := 0
		for _, e := range track.Events {
			if e.Type == "noteOn" && e.AtMs >= start && e.AtMs < end {
				v = max(v, e.Velocity)
			}
		}
		return v
	}
	var opening, middle, closing, soldiers int
	for _, d := range Classics(t) {
		if d.Number != 15 && d.Number != 38 {
			continue
		}
		raw, err := parseMIDI(d.MIDI)
		if err != nil {
			t.Fatal(err)
		}
		track := PerformClassical(d.Mutopia, Result{Full: raw}).Full
		if d.Number == 15 {
			opening, middle, closing = peak(track, 0, 18000), peak(track, 175500, 198000), peak(track, 315000, track.DurationMs)
		} else {
			soldiers = peak(track, 0, 6000)
		}
	}
	if closing == 0 || opening <= closing || middle-opening < 12 || soldiers-opening < 12 {
		t.Errorf("Clair de lune peaks %d/%d/%d, March opening %d", opening, middle, closing, soldiers)
	}
}
