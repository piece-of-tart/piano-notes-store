//go:build !integration

package media

import (
	"testing"

	"piano/contracts"
)

func TestKeyboardRange(t *testing.T) {
	t.Parallel()
	track := Track{DurationMs: 2000, Events: []Event{
		{Type: "sustain", Value: 127},
		{Type: "noteOn", Note: 12, Channel: 1, Velocity: 50},
		{Type: "noteOff", Note: 12, Channel: 1},
		{Type: "noteOn", Note: 36, Velocity: 60},
		{Type: "noteOff", Note: 36},
		{Type: "sustain", AtMs: 1},
		{Type: "noteOn", Note: 127, Velocity: 0, AtMs: 100},
		{Type: "noteOff", Note: 118, AtMs: 500},
		{Type: "noteOn", Note: 96, Velocity: 1, Channel: 15, AtMs: 1500},
		{Type: "noteOn", Note: 0, Velocity: 60, AtMs: 2000},
	}}
	if got := track.Keyboard(); got == nil || *got != (contracts.Keyboard{Low: 36, High: 96}) {
		t.Fatal(got)
	}
	if got := boundedTrack(track, 500).Keyboard(); got == nil || *got != (contracts.Keyboard{Low: 36, High: 36}) {
		t.Fatal(got)
	}
	track.Events = track.Events[:3]
	if got := track.Keyboard(); got != nil {
		t.Fatal(got)
	}
	track.Events = []Event{{Type: "noteOn", Note: 0, Velocity: 1}, {Type: "noteOn", Note: 127, Velocity: 1}}
	if got := track.Keyboard(); got == nil || *got != (contracts.Keyboard{Low: 0, High: 127}) {
		t.Fatal(got)
	}
}

func TestCatalogKeyboards(t *testing.T) {
	t.Parallel()
	expected := map[int]contracts.Keyboard{
		13: {Low: 33, High: 100}, 101: {Low: 43, High: 77},
		16: {Low: 28, High: 84}, 128: {Low: 46, High: 79},
		18: {Low: 23, High: 99}, 102: {Low: 45, High: 72}, 103: {Low: 35, High: 85},
		22: {Low: 29, High: 90}, 104: {Low: 43, High: 76}, 105: {Low: 38, High: 88},
		19: {Low: 34, High: 82}, 129: {Low: 43, High: 82},
		34: {Low: 42, High: 79}, 130: {Low: 43, High: 79},
		123: {Low: 40, High: 84}, 124: {Low: 38, High: 81}, 125: {Low: 33, High: 83},
		126: {Low: 38, High: 81}, 127: {Low: 41, High: 93},
	}
	pieces := append(Demos(t), Classics(t)...)
	pieces = append(pieces, Arrangements(t)...)
	for _, piece := range pieces {
		track, err := parseMIDI(piece.MIDI)
		if err != nil {
			t.Fatal(piece.Number, err)
		}
		full := boundedTrack(track, track.DurationMs)
		if piece.Number <= 12 {
			full = PerformDemo(Result{Full: full}).Full
		}
		keys := full.Keyboard()
		if keys == nil {
			t.Fatalf("missing range on edition %d", piece.Number)
		}
		if want, ok := expected[piece.Number]; ok && *keys != want {
			t.Errorf("edition %d: got %+v, want %+v", piece.Number, *keys, want)
		}
		delete(expected, piece.Number)
	}
	if len(expected) > 0 {
		t.Fatal("missing editions", expected)
	}
}
