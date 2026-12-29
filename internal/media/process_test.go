package media

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"image/png"
	"os"
	"reflect"
	"strings"
	"testing"
)

func fixture(t testing.TB, name string) []byte {
	t.Helper()
	data, err := os.ReadFile("../../tests/fixtures/" + name)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func TestTempoAndPreview(t *testing.T) {
	got, err := Process(context.Background(), Demos()[0].PDF, fixture(t, "tempo.mid"))
	if err != nil {
		t.Fatal(err)
	}
	for name, track := range map[string]Track{"full": got.Full, "preview": got.Preview} {
		var expected Track
		if err := json.Unmarshal(fixture(t, name+".json"), &expected); err != nil {
			t.Fatal(err)
		}
		if !reflect.DeepEqual(track, expected) {
			t.Errorf("%s\ngot: %+v\nwant: %+v", name, track, expected)
		}
	}
}

func TestDemoPairs(t *testing.T) {
	pieces := Demos()
	if len(pieces) != 12 {
		t.Fatalf("got %d demo pairs", len(pieces))
	}
	for _, piece := range pieces {
		t.Run(piece.Title, func(t *testing.T) {
			got, err := Process(context.Background(), piece.PDF, piece.MIDI)
			if err != nil {
				t.Fatal(err)
			}
			t.Logf("%d pages, %d ms, %d events", got.Pages, got.Full.DurationMs, len(got.Full.Events))
			if got.Pages < 1 || got.Full.DurationMs < 50_000 || got.Full.DurationMs > 150_000 ||
				len(got.Full.Events) < 32 || len(got.Preview.Events) == 0 {
				t.Fatal("missing music or unexpected duration")
			}
			if got.Preview.DurationMs != min(30_000, got.Full.DurationMs/4) {
				t.Fatal("preview not clipped")
			}
			for _, e := range got.Preview.Events {
				if e.AtMs > got.Preview.DurationMs {
					t.Fatal("preview leaks private events")
				}
			}
			cfg, err := png.DecodeConfig(bytes.NewReader(got.Image))
			if err != nil || cfg.Height != 600 || cfg.Width < 1200 {
				t.Fatalf("expected top third of A4 page, got %+v: %v", cfg, err)
			}
		})
	}
}

func TestRejectedInputs(t *testing.T) {
	pdf, midi := Demos()[0].PDF, fixture(t, "tempo.mid")
	for _, tc := range []struct {
		name      string
		pdf, midi []byte
		reason    string
	}{
		{"truncation", pdf, fixture(t, "truncated.mid"), "повреждён"},
		{"unsupported format", pdf, fixture(t, "unsupported.mid"), "PPQ"},
		{"invalid header", pdf, []byte("bogus"), "MIDI"},
		{"silent preview", pdf, typeZero([]byte{120, 0x90, 60, 80, 120, 0xff, 0x2f, 0}), "паузу"},
		{"PDF syntax", fixture(t, "broken.pdf"), midi, "PDF"},
		{"PDF header", midi, midi, "формате PDF"},
		{"huge PDF", make([]byte, MaxPDFBytes+1), midi, "15 МиБ"},
		{"huge MIDI", pdf, make([]byte, MaxMIDIBytes+1), "2 МиБ"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			got, err := Process(context.Background(), tc.pdf, tc.midi)
			if err == nil || !strings.Contains(err.Error(), tc.reason) {
				t.Fatalf("expected %q, got %v", tc.reason, err)
			}
			if !reflect.DeepEqual(got, Result{}) {
				t.Fatal("returned partial result")
			}
		})
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := Process(ctx, pdf, midi); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}
