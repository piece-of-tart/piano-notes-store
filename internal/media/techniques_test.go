//go:build !integration

package media

import (
	"bytes"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io/fs"
	"testing"

	"piano/contracts"
)

// A cell is the number of simultaneous attacks at an eighth-note pulse.
// Zero means the hand must still be holding a sound. Omit an unrelated part.
type techniqueBar struct {
	number      int
	right, left []int
}

func TestTechniqueTrials(t *testing.T) {
	t.Parallel()
	// Compare the relevant gesture, including the intentional differences
	// between the free exercise and the paid piece. No pitch comparison.
	bass := techniqueBar{1, []int{1, 0, 0, 1, 1, 0, 0, 0}, []int{1, 0, 0, 0, 1, 0, 0, 0}}
	three := []int{1, 0, 1, 0, 1, 0}
	four := []int{1, 0, 1, 0, 1, 0, 1, 0}
	splitSecond := []int{1, 0, 1, 1, 1, 0}
	eighths := []int{1, 1, 1, 1, 1, 1, 1, 1}
	pairs := techniqueBar{5, eighths[:6], three}
	held := techniqueBar{8, []int{1, 0, 0, 0, 0, 0}, eighths[:6]}
	change := techniqueBar{1, nil, []int{1, 0, 0, 0, 1, 0}}
	march := []int{1, 0, 2, 0, 1, 0, 2, 0}
	waltz := []int{1, 0, 2, 0, 2, 0}
	want := map[int]struct {
		source, first, start, end int
		paid, free                techniqueBar
	}{
		1:  {124, 5, 5760, 11520, techniqueBar{20, []int{1, 0, 0, 0, 1, 0, 0, 0}, eighths}, held},
		2:  {108, 1, 0, 12000, bass, change},
		3:  {124, 5, 5760, 11520, techniqueBar{1, []int{1, 1, 1, 1, 1, 1, 1, 0}, eighths}, held},
		4:  {123, 1, 0, 6000, techniqueBar{1, splitSecond, waltz}, techniqueBar{1, splitSecond, three}},
		5:  {124, 1, 0, 5760, techniqueBar{3, four, []int{1, 0, 1, 1, 1, 0, 1, 0}}, techniqueBar{2, three, eighths[:6]}},
		6:  {108, 1, 0, 12000, bass, change},
		7:  {123, 5, 6000, 12000, techniqueBar{1, []int{1, 1, 1, 1, 1, 0}, waltz}, pairs},
		8:  {103, 26, 62500, 71389, techniqueBar{1, nil, march}, techniqueBar{26, nil, march}},
		9:  {123, 5, 6000, 12000, techniqueBar{1, eighths, []int{2, 0, 1, 0, 1, 0, 1, 0}}, pairs},
		10: {108, 1, 0, 12000, bass, change},
		11: {124, 5, 5760, 11520, techniqueBar{1, []int{1, 1, 1, 0, 1, 1, 1, 0}, eighths}, held},
		12: {124, 5, 5760, 11520, techniqueBar{20, held.right, three}, held},
	}
	data, err := readGuideFixture("techniques")
	if err != nil {
		t.Fatal(err)
	}
	var trials []struct {
		Number, Source, From, To, Start, End int
		Keyboard                             contracts.Keyboard
	}
	if err := json.Unmarshal(data, &trials); err != nil {
		t.Fatal(err)
	}
	for _, trial := range trials {
		expected, ok := want[trial.Number]
		if !ok || trial.Source != expected.source || trial.From != expected.first ||
			trial.To != trial.From+3 || trial.Start != expected.start || trial.End != expected.end {
			t.Fatalf("unexpected or repeated technique trial %+v", trial)
		}
		delete(want, trial.Number)
		t.Run(fmt.Sprint(trial.Number), func(t *testing.T) {
			paid := techniqueTrack(t, trial.Number)
			expected.paid.check(t, paid, 0, paid.DurationMs, 1, 32)
			free := techniqueTrack(t, trial.Source)
			// A four-bar passage can fit a shorter keyboard than the entire
			// score. The next downbeat is outside the repeated interval.
			fragment := Track{DurationMs: trial.End - trial.Start}
			for _, e := range free.Events {
				if e.AtMs >= trial.Start && e.AtMs < trial.End {
					e.AtMs -= trial.Start
					fragment.Events = append(fragment.Events, e)
				}
			}
			if keys := fragment.Keyboard(); keys == nil || *keys != trial.Keyboard {
				t.Errorf("trial keyboard %+v does not match MIDI %+v", trial.Keyboard, keys)
			}
			// Mozart changes the bass on beat three in bars 1–3. Grieg
			// alternates bass and dyads throughout the selected four bars.
			last := expected.free.number
			switch trial.Source {
			case 108:
				last = 3
			case 103:
				last = 29
			}
			for bar := expected.free; bar.number <= last; bar.number++ {
				bar.check(t, free, trial.Start, trial.End, trial.From, 4)
			}
		})
	}
	if len(want) != 0 {
		t.Error("not all paid editions have a technique trial")
	}
}

func techniqueTrack(t *testing.T, number int) Track {
	t.Helper()
	folder := "classical"
	if number <= 12 {
		folder = "scores"
	} else if number == 103 {
		folder = "arrangements"
	}
	raw, err := fs.ReadFile(demos, fmt.Sprintf("%s/%02d.mid", folder, number))
	if err != nil {
		t.Fatal(err)
	}
	track, err := parseMIDI(raw)
	if err != nil {
		t.Fatal(err)
	}
	if number <= 12 {
		// In the original demos the hands have separate tracks on one
		// channel. Track 0 contains the right hand and the tempo map.
		if len(raw) < 22 || binary.BigEndian.Uint32(raw[4:]) != 6 || binary.BigEndian.Uint16(raw[10:]) != 2 {
			t.Fatal("expected a two-track demo with the standard MIDI header")
		}
		size := binary.BigEndian.Uint32(raw[18:22])
		first := bytes.Clone(raw[:22+size])
		binary.BigEndian.PutUint16(first[10:], 1)
		right, err := parseMIDI(first)
		if err != nil {
			t.Fatal(err)
		}
		for i, event := range track.Events {
			if len(right.Events) > 0 && right.Events[0] == event {
				right.Events = right.Events[1:]
			} else {
				track.Events[i].Channel = 1
			}
		}
		if len(right.Events) != 0 {
			t.Fatal("could not separate demo hands")
		}
	}
	return track
}

func (bar techniqueBar) check(t *testing.T, track Track, start, end, first, bars int) {
	t.Helper()
	for hand, pulses := range [][]int{bar.right, bar.left} {
		for i, want := range pulses {
			// Interpolate within the fixed-tempo passage, allowing for
			// rounding the time of both boundaries to whole milliseconds.
			count := bars * len(pulses)
			slot := (bar.number-first)*len(pulses) + i
			ms := start + (slot*(end-start)+count/2)/count
			attacks, active := 0, 0
			for _, e := range track.Events {
				if e.AtMs > ms+1 {
					break
				}
				if e.Channel != hand {
					continue
				}
				switch e.Type {
				case "noteOn":
					active++
					if e.AtMs >= ms-1 {
						attacks++
					}
				case "noteOff":
					active--
				}
			}
			if attacks != want || active == 0 {
				t.Errorf("bar %d hand %d at %dms: %d attacks (%d held), want %d attacks", bar.number, hand, ms, attacks, active, want)
			}
		}
	}
}
