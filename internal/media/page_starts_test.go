//go:build !integration

package media

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"testing"
)

// The printed bar numbers on page two were checked against these exact
// editions. Recheck the page break before accepting replacement files.
func TestDemoSecondPageStarts(t *testing.T) {
	t.Parallel()
	checked := map[int]struct {
		bar       int
		pdf, midi string
	}{
		1:  {26, "6a071519d7bcb8a6ddef239f254b89d047ef8652692067178decdd2d551072d7", "b1cf871b31b63c765bdac2a6b0be0feb55c4c19cb50be254f152e1326dfbac39"},
		3:  {26, "4df3e6b2a951a3ef4265e9cbe2f68129220083c38db791b2df974c2766501da3", "12f14d6b7508f6adae3febb44124880577a00daccdbc43d2b865f62ab97f0511"},
		9:  {26, "36afba11dadccc16b76082cacd602fe879ee8d28b3efc1f9a7b33bc6f90f7610", "e0f6d4beaecdc1cd56060d67db5d51513a2bd877e81f36c458b75e6502a8bff2"},
		11: {25, "524d5f24c1b968edeeee471215f29c516faad2cbac854abba601156b26f371d6", "06a0c48811b2c7251f2fc9f8041fa731e8c82e864c26930803d2f8965f59bf60"},
	}
	data, err := readGuideFixture("pageStarts")
	if err != nil {
		t.Fatal(err)
	}
	var starts []struct{ Number, StartMs int }
	if err := json.Unmarshal(data, &starts); err != nil {
		t.Fatal(err)
	}
	demos := Demos(t)
	for _, cue := range starts {
		w, ok := checked[cue.Number]
		if !ok || cue.Number > len(demos) {
			t.Fatalf("unexpected or repeated page cue %d", cue.Number)
		}
		delete(checked, cue.Number)
		d := demos[cue.Number-1]
		if fmt.Sprintf("%x", sha256.Sum256(d.PDF)) != w.pdf || fmt.Sprintf("%x", sha256.Sum256(d.MIDI)) != w.midi {
			t.Errorf("%d: edition changed, check the printed start of page two against the performance", d.Number)
		}
		track, err := parseMIDI(d.MIDI)
		if err != nil {
			t.Fatal(err)
		}
		full := PerformDemo(Result{Full: boundedTrack(track, track.DurationMs)}).Full
		// The originals have 32 equal bars. PerformDemo can move either hand
		// by up to 25 ms. Select the earliest attack on the printed downbeat.
		beat := (w.bar - 1) * track.DurationMs / 32
		first := -1
		for _, e := range full.Events {
			if e.Type == "noteOn" && e.AtMs >= beat-25 && e.AtMs <= beat+25 {
				first = e.AtMs
				break
			}
		}
		if first < 0 || first != cue.StartMs {
			t.Errorf("%d: page two starts at %d ms in reader, bar %d begins at %d ms in performance", d.Number, cue.StartMs, w.bar, first)
		}
	}
	for n := range checked {
		t.Errorf("missing page cue for edition %d", n)
	}
}
