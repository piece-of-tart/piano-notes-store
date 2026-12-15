//go:build !integration

package media

import (
	"bytes"
	"encoding/binary"
	"reflect"
	"testing"
)

func TestDemoPerformance(t *testing.T) {
	t.Parallel()
	for _, piece := range Demos(t) {
		t.Run(piece.Title, func(t *testing.T) {
			original, err := parseMIDI(piece.MIDI)
			if err != nil {
				t.Fatal(err)
			}
			// Independently identify every melody attack by reading only
			// track 0, including its tempo map, from the two-track export.
			size := binary.BigEndian.Uint32(piece.MIDI[18:22])
			first := bytes.Clone(piece.MIDI[:22+size])
			binary.BigEndian.PutUint16(first[10:], 1)
			right, err := parseMIDI(first)
			if err != nil {
				t.Fatal(err)
			}
			melody := make(map[Event]bool)
			for _, e := range right.Events {
				melody[e] = true
			}
			duration := original.DurationMs
			cutoff := min(30_000, duration/4)
			source := Result{Full: boundedTrack(original, duration), Preview: boundedTrack(original, cutoff)}
			got := PerformDemo(source)
			if !reflect.DeepEqual(source.Full, boundedTrack(original, duration)) ||
				!reflect.DeepEqual(source.Preview, boundedTrack(original, cutoff)) {
				t.Fatal("demo playback mutated the source tracks")
			}
			if got.Full.DurationMs != duration || !reflect.DeepEqual(got.Preview, boundedTrack(got.Full, cutoff)) {
				t.Fatal("duration changed or preview diverged from full performance")
			}

			// A small hand offset can reorder simultaneous notes. Compare
			// events per key to detect dropped notes and stuck releases.
			var keys [128][]Event
			for _, e := range source.Full.Events {
				keys[e.Note] = append(keys[e.Note], e)
			}
			velocities := make(map[int]bool)
			last, pedalStart, captured := 0, -1, 0
			for _, e := range got.Full.Events {
				if e.AtMs < last || e.AtMs > duration || e.Channel != 0 {
					t.Fatalf("invalid event %+v", e)
				}
				last = e.AtMs
				if e.Type == "sustain" {
					if e.Value == 127 && pedalStart == -1 {
						pedalStart = e.AtMs
					} else if e.Value == 0 && pedalStart >= 0 && pedalStart*32/duration == e.AtMs*32/duration {
						pedalStart = -1
					} else {
						t.Fatalf("unclean pedal change at %d", e.AtMs)
					}
					continue
				}
				if len(keys[e.Note]) == 0 {
					t.Fatalf("extra key event %+v", e)
				}
				prev := keys[e.Note][0]
				keys[e.Note] = keys[e.Note][1:]
				if prev.Type != e.Type || e.AtMs < prev.AtMs-25 || e.AtMs > prev.AtMs+25 {
					t.Fatalf("changed key or excessive drift: %+v -> %+v", prev, e)
				}
				if e.Type == "noteOff" {
					if pedalStart >= 0 && e.AtMs < cutoff {
						captured++
					}
					continue
				}
				if (e.Velocity > prev.Velocity) != melody[prev] || e.Velocity < 1 || e.Velocity > 127 {
					t.Fatalf("incorrect voicing: %+v -> %+v", prev, e)
				}
				if e.AtMs < cutoff {
					velocities[e.Velocity] = true
				}
			}
			for key, rest := range keys {
				if len(rest) != 0 {
					t.Fatalf("dropped events for key %d", key)
				}
			}
			if pedalStart >= 0 || captured == 0 || len(velocities) < 8 {
				t.Fatalf("pedal start %d, preview captures %d, dynamics %d", pedalStart, captured, len(velocities))
			}
		})
	}
}
