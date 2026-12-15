//go:build !integration

package media

import (
	"bytes"
	"encoding/binary"
	"errors"
	"reflect"
	"strings"
	"testing"
)

// A type 0 score with a single track, 500 ticks per beat. With default
// 120 BPM one tick lasts 1 ms.
func typeZero(body []byte) []byte {
	data := []byte("MThd\x00\x00\x00\x06\x00\x00\x00\x01\x01\xf4MTrk")
	data = binary.BigEndian.AppendUint32(data, uint32(len(body)))
	return append(data, body...)
}

func TestTypeZero(t *testing.T) {
	t.Parallel()
	got, err := parseMIDI(typeZero([]byte{
		0, 0xc0, 5, 0, 0xd0, 14, // Program and channel pressure have one data byte.
		0, 0xf0, 2, 1, 0xf7, 0, 0xf7, 0, // Ignore SysEx bytes.
		0, 0xb0, 1, 10, // Modulation is not a pedal event.
		0, 0x92, 64, 100, 100, 67, 90, 100, 64, 0, 100, 67, 0,
		100, 0xff, 0x2f, 0,
	}))
	if err != nil {
		t.Fatal(err)
	}
	want := Track{DurationMs: 400, Events: []Event{
		{Type: "noteOn", Channel: 2, Note: 64, Velocity: 100},
		{AtMs: 100, Type: "noteOn", Channel: 2, Note: 67, Velocity: 90},
		{AtMs: 200, Type: "noteOff", Channel: 2, Note: 64},
		{AtMs: 300, Type: "noteOff", Channel: 2, Note: 67},
	}}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %+v, want %+v", got, want)
	}
	fragment := boundedTrack(got, 100)
	if len(fragment.Events) != 2 || fragment.Events[1].Type != "noteOff" || fragment.Events[1].Note != 64 {
		t.Fatal("next chord at boundary must not be sent")
	}
}

func TestMalformedTracks(t *testing.T) {
	t.Parallel()
	for name, body := range map[string][]byte{
		"no running status": {0, 70, 30},
		"truncated event":   {0, 0x90, 60},
		"malformed delta":   {0x80, 0x80, 0x80, 0x80, 0},
		"bad key":           {0, 0x80, 128, 100},
		"zero tempo":        {0, 0xff, 0x51, 3, 0, 0, 0},
		"missing end":       {0, 0x90, 60, 90},
		"bad meta size":     {0, 0xff, 0x51, 3, 0, 1},
		"bad tempo size":    {0, 0xff, 0x51, 2, 0, 1},
		"premature end":     {0, 0xff, 0x2f, 0, 1},
		"unsupported event": {0, 0xf1},
	} {
		t.Run(name, func(t *testing.T) {
			if _, err := parseMIDI(typeZero(body)); !errors.Is(err, errMIDI) {
				t.Errorf("got %v", err)
			}
		})
	}
}

func TestMIDIResourceLimits(t *testing.T) {
	t.Parallel()
	overDuration := []byte{0, 0x90, 60, 100, 0xff, 0xff, 0xff, 0x7f, 0xff, 0x2f, 0}
	tooMany := bytes.Repeat([]byte{0, 0xc0, 0}, maxEvents+1)
	for reason, body := range map[string][]byte{"15 минут": overDuration, "100 000": tooMany} {
		if _, err := parseMIDI(typeZero(body)); err == nil || !strings.Contains(err.Error(), reason) {
			t.Errorf("expected %q, got %v", reason, err)
		}
	}
}

func FuzzParseMIDI(f *testing.F) {
	f.Add(fixture(f, "tempo.mid"))
	f.Add(Demos(f)[0].MIDI)
	f.Fuzz(func(t *testing.T, data []byte) {
		tr, err := parseMIDI(data)
		if err != nil {
			return
		}
		if tr.DurationMs > MaxDurationMs || tr.DurationMs <= 0 {
			t.Fatal("duration outside bounds")
		}
		for _, span := range []int{tr.DurationMs, min(30_000, tr.DurationMs/4)} {
			prev := 0
			for _, e := range boundedTrack(tr, span).Events {
				if e.AtMs < prev || e.AtMs > span {
					t.Fatal("event outside bounds")
				}
				prev = e.AtMs
			}
		}
	})
}
