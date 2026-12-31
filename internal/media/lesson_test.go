//go:build !integration

package media

import (
	"encoding/json"
	"testing"
)

// The twelve pilot scores have 32 equal bars. PerformDemo moves attacks
// around the beat, so cutting at 4/32 of the file can split a downbeat.
func TestLessonCues(t *testing.T) {
	t.Parallel()
	type cue struct {
		Number, DurationMs, FirstEnd, MiddleStart, MiddleEnd int
	}
	var actual []cue
	for _, piece := range Demos(t) {
		source, err := parseMIDI(piece.MIDI)
		if err != nil {
			t.Fatal(err)
		}
		ms := source.DurationMs
		performance := PerformDemo(Result{
			Full: boundedTrack(source, ms), Preview: boundedTrack(source, min(ms/4, 30_000)),
		}).Full
		// In the demo performances each attack stays within 25 ms of
		// its notated time. Both loops use the first attack of the next
		// bar as their exclusive end. The previous chord must be clear
		// to prevent retriggering it when playback starts mid-track.
		downbeat := func(bar int) int {
			t.Helper()
			beat := (bar - 1) * ms / 32
			held, pedal := 0, false
			for _, e := range performance.Events {
				if e.AtMs > beat+25 {
					break
				}
				switch e.Type {
				case "noteOn":
					if e.AtMs >= beat-25 {
						if held != 0 || pedal {
							t.Fatalf("%s, bar %d: previous notes spill into the lesson", piece.Title, bar)
						}
						return e.AtMs
					}
					held++
				case "noteOff":
					held--
				case "sustain":
					pedal = e.Value >= 64
				}
			}
			t.Fatalf("%s, bar %d: missing downbeat", piece.Title, bar)
			return 0
		}
		if downbeat(1) != 0 {
			t.Fatalf("%s no longer starts at zero", piece.Title)
		}
		actual = append(actual, cue{piece.Number, ms, downbeat(5), downbeat(17), downbeat(21)})
	}
	data, err := readGuideFixture("lessonCues")
	if err != nil {
		t.Fatal(err)
	}
	var cues []cue
	if err := json.Unmarshal(data, &cues); err != nil {
		t.Fatal(err)
	}
	if len(cues) != len(actual) {
		t.Fatalf("got %d lesson cues, want %d", len(cues), len(actual))
	}
	for i := range actual {
		if actual[i] != cues[i] {
			t.Errorf("lesson cues %+v, performance %+v", cues[i], actual[i])
		}
	}
}
