//go:build !integration

package media

import (
	"context"
	"errors"
	"reflect"
	"strings"
	"testing"
)

func TestRejectedInputs(t *testing.T) {
	t.Parallel()
	pdf, midi := Demos(t)[0].PDF, fixture(t, "tempo.mid")
	for _, tc := range []struct {
		name      string
		pdf, midi []byte
		reason    string
	}{
		{"truncation", pdf, fixture(t, "truncated.mid"), "повреждён"},
		{"unsupported format", pdf, fixture(t, "unsupported.mid"), "PPQ"},
		{"invalid header", pdf, []byte("bogus"), "MIDI"},
		{"silent preview", pdf, typeZero([]byte{120, 0x90, 60, 80, 120, 0xff, 0x2f, 0}), "паузу"},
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
