//go:build integration

package media

import (
	"bytes"
	"encoding/json"
	"image/png"
	"reflect"
	"strings"
	"testing"
)

func TestTempoAndPreview(t *testing.T) {
	got, err := Process(t.Context(), Demos(t)[0].PDF, fixture(t, "tempo.mid"))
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
	pieces := Demos(t)
	if len(pieces) != 12 {
		t.Fatalf("got %d demo pairs", len(pieces))
	}
	for _, piece := range pieces {
		t.Run(piece.Title, func(t *testing.T) {
			got, err := Process(t.Context(), piece.PDF, piece.MIDI)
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

func TestBrokenPDF(t *testing.T) {
	got, err := Process(t.Context(), fixture(t, "broken.pdf"), fixture(t, "tempo.mid"))
	if err == nil || !strings.Contains(err.Error(), "PDF") || !reflect.DeepEqual(got, Result{}) {
		t.Fatalf("expected PDF rejection without partial result, got %v", err)
	}
}
