package media

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"os"
	"slices"
	"testing"
)

// Printed page starts were matched to the unfolded MIDI, including first
// and second endings. A replacement engraving requires checking both again.
func TestClassicalTurns(t *testing.T) {
	checked := map[int]struct {
		pages     int
		attacks   [2]int
		pdf, midi string
	}{
		19:  {2, [2]int{191, 148}, "55f7c9e3c63f3006f50f44eccdfb7b4f74b70cd9c606a62d377138450994a782", "6e0045d5783ff28dedcf05813074fe407ca3846e5e2a7246f2793ac5614e4851"},
		120: {4, [2]int{1460, 1023}, "7623bbcc69608c5e3dee9719bd81890ae8dd55088a6f51a25bd8234646bd6706", "a8ff24b340900baaa53e43ad575bc1857721706f0bd420425446f8b14e252420"},
		121: {16, [2]int{3629, 3621}, "f01f2da924c8a3242f785bfd0c1529b04032fbee38fc7960de6ed7fab3bff407", "cba2978986da83870f6d4a84406a9ed923adebf865f19931d629fde204c388d8"},
		122: {4, [2]int{904, 904}, "444ac71285ba0d38bdeb84e60eb01d08c9f971d629ba2b7f25a7769e632d2243", "5e6ac4bfa8fd44daf75dc09bc5097f97e0afd8e913a0aa7644b064644f4f61ce"},
	}
	data, err := os.ReadFile("../../web/src/reader/classicalTurns.json")
	if err != nil {
		t.Fatal(err)
	}
	var tables []struct {
		Number int
		Turns  [][2]int
	}
	if err := json.Unmarshal(data, &tables); err != nil {
		t.Fatal(err)
	}
	pieces := Classics()
	for _, table := range tables {
		n := table.Number
		want, ok := checked[n]
		if !ok {
			t.Fatalf("unverified or duplicate timing for %d", n)
		}
		delete(checked, n)
		i := slices.IndexFunc(pieces, func(d Demo) bool { return d.Number == n })
		if i < 0 {
			t.Fatalf("no edition %d", n)
		}
		d := pieces[i]
		if fmt.Sprintf("%x", sha256.Sum256(d.PDF)) != want.pdf || fmt.Sprintf("%x", sha256.Sum256(d.MIDI)) != want.midi {
			t.Fatalf("%d: check printed repeats, page turns and performance against the new edition", n)
		}
		raw, err := parseMIDI(d.MIDI)
		if err != nil {
			t.Fatal(err)
		}
		in := Result{Full: boundedTrack(raw, raw.DurationMs), Preview: boundedTrack(raw, 30000)}
		out := PerformClassical(d.Mutopia, in)
		if out.Full.DurationMs != raw.DurationMs || len(out.Full.Events) != len(in.Full.Events) || !slices.Equal(out.Preview.Events, boundedTrack(out.Full, 30000).Events) {
			t.Fatalf("%d: performance changed the timeline or preview", n)
		}
		onsets := map[int]bool{}
		levels := map[int]bool{}
		var counts [2]int
		for i, e := range out.Full.Events {
			old := in.Full.Events[i]
			if n == 122 {
				old.Channel--
			}
			if e.Type == "noteOn" {
				ch := e.Channel
				if n == 121 {
					ch--
				}
				if ch < 0 || ch > 1 || e.Velocity < 1 || e.Velocity > 127 {
					t.Fatalf("%d: invalid attack %+v", n, e)
				}
				counts[ch]++
				onsets[e.AtMs] = true
				levels[e.Velocity] = true
				if n != 120 {
					if old.Velocity != 127 {
						t.Fatalf("%d: source now has dynamics", n)
					}
					old.Velocity = e.Velocity
				}
			}
			if old != e {
				t.Fatalf("%d: changed source event %+v to %+v", n, old, e)
			}
		}
		if counts != want.attacks || len(levels) < 12 {
			t.Errorf("%d: attacks %v, %d dynamics", n, counts, len(levels))
		}
		seen := map[int]bool{}
		previous := -1
		for j, row := range table.Turns {
			at, page := row[0], row[1]
			if j == 0 && (at != 0 || page != 1) || at <= previous || !onsets[at] || page < 1 || page > want.pages {
				t.Errorf("%d: invalid page turn %v", n, row)
			}
			seen[page] = true
			previous = at
		}
		if len(seen) != want.pages {
			t.Errorf("%d: %d pages of %d", n, len(seen), want.pages)
		}
	}
	if len(checked) > 0 {
		t.Errorf("missing page cues for %v", checked)
	}
}
