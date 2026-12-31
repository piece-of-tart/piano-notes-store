//go:build !integration

package media

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io/fs"
	"slices"
	"testing"
)

func TestSchumannInterpretation(t *testing.T) {
	t.Parallel()
	for _, w := range []struct {
		number, mutopia, duration, soprano, last int
		hands                                    [2]int
	}{
		{19, 504, 110683, 118, 105206, [2]int{191, 148}},
		{34, 354, 36667, 50, 35000, [2]int{102, 120}},
	} {
		t.Run(fmt.Sprint(w.number), func(t *testing.T) {
			track := schumannTrack(t, Classics(t), w.number)
			in := Result{Full: boundedTrack(track, track.DurationMs), Preview: boundedTrack(track, 15000)}
			before := slices.Clone(in.Full.Events)
			out := PerformClassical(w.mutopia, in)
			if !slices.Equal(before, in.Full.Events) || len(before) != len(out.Full.Events) ||
				out.Full.DurationMs != w.duration || out.Preview.DurationMs != in.Preview.DurationMs ||
				!slices.Equal(out.Preview.Events, boundedTrack(out.Full, 15000).Events) {
				t.Fatal("source, timeline or preview changed")
			}
			melody := schumannSoprano(track)
			var attacks [2]int
			lead, other := map[int]int{}, map[int]int{}
			for i, e := range out.Full.Events {
				old := before[i]
				if e.Type == "noteOn" {
					if e.Channel > 1 || e.Velocity < 24 || e.Velocity > 85 {
						t.Fatalf("unexpected attack %+v", e)
					}
					attacks[e.Channel]++
					old.Velocity = e.Velocity
					if e.Channel == 0 && melody[e.AtMs] == e.Note {
						lead[e.AtMs] = e.Velocity
					} else {
						other[e.AtMs] = max(other[e.AtMs], e.Velocity)
					}
				}
				if e != old {
					t.Fatalf("changed more than velocity at event %d", i)
				}
			}
			if attacks != w.hands || len(lead) != w.soprano || lead[w.last] == 0 || lead[w.last] >= lead[0] {
				t.Fatalf("wrong staves, melody or cadence: %v, %d melody attacks", attacks, len(lead))
			}
			for at, v := range lead {
				if v-other[at] < 8 {
					t.Errorf("inner voice obscures melody at %d ms", at)
				}
			}
			// A new inner voice sounds under the first sustained note.
			under, main := 2007, 936
			if w.number == 34 {
				under, main = 556, 0
			}
			if lead[under] != 0 || other[under] == 0 || other[under] >= lead[main]-10 {
				t.Errorf("accompaniment became melody at %d ms", under)
			}
		})
	}
}

func schumannTrack(t *testing.T, editions []Demo, number int) Track {
	t.Helper()
	for _, d := range editions {
		if d.Number != number {
			continue
		}
		if d.Excerpt || d.Level != 1 && d.Base != 0 {
			t.Fatalf("edition %d is no longer a complete score at the expected level", number)
		}
		track, err := parseMIDI(d.MIDI)
		if err != nil {
			t.Fatal(err)
		}
		return track
	}
	t.Fatalf("missing edition %d", number)
	return Track{}
}

type schumannGuide struct {
	Number, Family, BPM, DurationMs, Start, End int
	Meter                                       string
}

func TestSchumannReductions(t *testing.T) {
	t.Parallel()
	rawGuides, err := readGuideFixture("schumann")
	if err != nil {
		t.Fatal(err)
	}
	var guides []schumannGuide
	if err := json.Unmarshal(rawGuides, &guides); err != nil || len(guides) != 4 {
		t.Fatalf("want four Schumann guides, found %d, error %v", len(guides), err)
	}
	// Both MIDI files play the written bars once. Use the actual clock of
	// Träumerei, including its pickup, ritardandi and the bar 22 fermata.
	dream := []int{936, 5221, 9507, 13793, 18079, 22364, 26650, 30936, 36336, 40808, 45094,
		49380, 53665, 57951, 62237, 66523, 71218, 75664, 79950, 84236, 88521, 92807, 97587, 102446, 110683}
	lands := make([]int, 23)
	for i := range lands {
		lands[i] = (2*i*833333 + 500) / 1000
	}
	for _, w := range []struct {
		number, base, beats, pickup, fifths int
		starts                              []int
		tempo                               map[int]int
		attacks                             [2]int
	}{
		{129, 19, 4, 1, 255, dream, map[int]int{1: 54, 8: 50, 9: 54, 16: 48, 17: 54, 22: 46}, [2]int{117, 55}},
		{130, 34, 2, 0, 1, lands, map[int]int{1: 66, 9: 62, 14: 56, 15: 66, 21: 58}, [2]int{50, 40}},
	} {
		t.Run(fmt.Sprint(w.number), func(t *testing.T) {
			source := schumannTrack(t, Classics(t), w.base)
			top := schumannSoprano(source)
			track := schumannTrack(t, Arrangements(t), w.number)
			raw, err := fs.ReadFile(demos, fmt.Sprintf("arrangements/%d.mid", w.number))
			if err != nil || !bytes.Contains(raw, []byte{0xff, 0x58, 4, byte(w.beats), 2, 24, 8, 0, 0xff, 0x59, 2, byte(w.fifths), 0}) {
				t.Fatal("incorrect meter or major key")
			}
			if keys := track.Keyboard(); keys == nil || keys.Low < 36 || keys.High > 84 {
				t.Fatalf("outside C2–C6: %+v", keys)
			}

			// Work in half-microseconds, rounding only the final onset as
			// parseMIDI does. The left hand can move only on a full beat.
			quarter := func(bpm int) int { return (60000000 + bpm/2) / bpm }
			pulse := quarter(w.tempo[1])
			elapsed := 2 * w.pickup * pulse
			grid := map[int]int{0: 0}
			starts := make([]int, len(w.starts))
			for bar := 1; bar < len(w.starts); bar++ {
				if bpm := w.tempo[bar]; bpm > 0 {
					pulse = quarter(bpm)
				}
				start := (elapsed + 1000) / 2000
				starts[bar-1] = start
				for eighth := 0; eighth < 2*w.beats; eighth++ {
					grid[(elapsed+1000)/2000] = eighth
					elapsed += pulse
				}
				var full, reduced []int
				for _, e := range source.Events {
					if e.AtMs >= w.starts[bar-1] && e.AtMs < w.starts[bar] && e.Type == "noteOn" && e.Channel == 0 && top[e.AtMs] == e.Note {
						full = append(full, e.Note)
					}
				}
				first := [2]bool{}
				for _, e := range track.Events {
					if e.Type != "noteOn" || e.AtMs < start || e.AtMs >= (elapsed+1000)/2000 {
						continue
					}
					if e.AtMs == start && e.Channel < 2 {
						first[e.Channel] = true
					}
					if e.Channel == 0 {
						reduced = append(reduced, e.Note)
					}
				}
				// Bars 8 and 16 of Träumerei bring a grace note and a
				// lower response out from under a held upper voice.
				if w.number == 129 && (bar == 6 || bar == 10 || bar == 14 || bar == 22) {
					// A repeated high note becomes a tie in these bars.
					full = slices.Compact(full)
				}
				if w.number == 129 && bar == 8 {
					full = []int{74, 76, 72, 60}
				}
				if w.number == 129 && bar == 16 {
					full = []int{74, 69, 65, 67, 60}
				}
				if !first[0] || !first[1] || !slices.Equal(reduced, full) {
					t.Errorf("bar %d lost downbeat or melody", bar)
				}
			}
			starts[len(starts)-1] = (elapsed + 1000) / 2000
			if starts[len(starts)-1] != track.DurationMs {
				t.Errorf("wrong total duration %d", track.DurationMs)
			}
			// Exercises cover bars 9–14 or 21–24, ending before the next
			// section or at the precise release of the final chord.
			from, end, bpm := 9, 15, 72
			if w.base == 19 {
				from, end, bpm = 21, 25, 60
			}
			meter := fmt.Sprintf("%d/4", w.beats)
			for _, guide := range []schumannGuide{
				{w.base, w.base, bpm, source.DurationMs, w.starts[from-1], w.starts[end-1], meter},
				{w.number, w.base, w.tempo[1], track.DurationMs, starts[from-1], starts[end-1], meter},
			} {
				if !slices.Contains(guides, guide) {
					t.Errorf("missing exercise coordinates %+v", guide)
				}
			}
			var down, last, attacks [2]int
			for _, e := range track.Events {
				h := e.Channel
				if h > 1 {
					t.Fatal("unknown hand")
				}
				switch e.Type {
				case "noteOn":
					i, ok := grid[e.AtMs]
					if !ok || h == 1 && i%2 != 0 || down[h] != 0 ||
						last[h] != 0 && (e.Note > last[h]+12 || e.Note < last[h]-12) {
						t.Fatalf("unexpected rhythm, chord or leap at %d ms", e.AtMs)
					}
					attacks[h]++
					down[h], last[h] = e.Note, e.Note
					if down[0] != 0 && down[0] <= down[1] {
						t.Fatalf("hands cross at %d ms", e.AtMs)
					}
				case "noteOff":
					if down[h] != e.Note {
						t.Fatalf("unpaired release at %d ms", e.AtMs)
					}
					down[h] = 0
				}
			}
			if down != [2]int{} || attacks != w.attacks {
				t.Fatalf("wrong hand counts %v or hanging notes %v", attacks, down)
			}
		})
	}
}
