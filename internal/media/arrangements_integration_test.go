//go:build integration

package media

import (
	"bytes"
	"crypto/sha256"
	"fmt"
	"image/png"
	"strings"
	"testing"
)

func TestArrangementCatalog(t *testing.T) {
	// Edition numbers are also used in permanent links and the seed data.
	want := map[int]struct {
		base, level, pages int
		excerpt            bool
	}{
		101: {13, 1, 1, true},
		102: {18, 1, 1, true},
		103: {18, 2, 4, false},
		104: {22, 1, 1, true},
		105: {22, 2, 2, true},
		128: {16, 1, 1, false},
		129: {19, 1, 1, false},
		130: {34, 1, 1, false},
	}
	originals := map[int]Demo{}
	pdfs := map[[32]byte]int{}
	for _, d := range Classics(t) {
		originals[d.Number] = d
		pdfs[sha256.Sum256(d.PDF)] = d.Number
	}

	// A slower playback of the same notes isn't a simpler arrangement.
	attacks := map[int][4]int{}
	for _, d := range Arrangements(t) {
		expected, ok := want[d.Number]
		if !ok {
			t.Fatalf("unexpected or repeated edition %d", d.Number)
		}
		delete(want, d.Number)
		t.Run(fmt.Sprintf("%d_%s", d.Number, d.Title), func(t *testing.T) {
			base, ok := originals[d.Base]
			if !ok || d.Base != expected.base || d.Level != expected.level || d.Level >= base.Level {
				t.Fatalf("invalid original %d or difficulty %d", d.Base, d.Level)
			}
			kind := "Полная учебная версия"
			if expected.excerpt {
				kind = "Учебный фрагмент"
			}
			if d.Excerpt != expected.excerpt || d.Composer != base.Composer || d.Title != base.Title ||
				!strings.Contains(d.Source, base.Source) || !strings.HasPrefix(d.Arranger, kind+" · ") {
				t.Errorf("inconsistent attribution: %q, %q, %q, %q", d.Composer, d.Title, d.Source, d.Arranger)
			}
			hash := sha256.Sum256(d.PDF)
			if other, ok := pdfs[hash]; ok {
				t.Errorf("reuses PDF from edition %d", other)
			}
			pdfs[hash] = d.Number

			// Exercise the exact processing path used to seed these editions.
			got, err := Process(t.Context(), d.PDF, d.MIDI)
			if err != nil {
				t.Fatal(err)
			}
			cfg, err := png.DecodeConfig(bytes.NewReader(got.Image))
			if got.Pages != expected.pages || err != nil || cfg.Height != 600 || cfg.Width < 1200 {
				t.Errorf("unexpected PDF: %d pages, preview %+v: %v", got.Pages, cfg, err)
			}
			if !hasSound(got.Full) || !hasSound(got.Preview) || got.Preview.DurationMs != min(30_000, got.Full.DurationMs/4) {
				t.Error("missing or incorrectly clipped performance")
			}

			counts := attacks[d.Base]
			if counts[base.Level] == 0 {
				original, err := parseMIDI(base.MIDI)
				if err != nil {
					t.Fatal(err)
				}
				counts[base.Level] = countAttacks(original)
			}
			counts[d.Level] = countAttacks(got.Full)
			attacks[d.Base] = counts
		})
	}
	for number := range want {
		t.Errorf("missing arrangement %d", number)
	}
	for base, counts := range attacks {
		previous := 0
		for _, count := range counts[1:] {
			if count == 0 { // Not all levels run under go test -run.
				continue
			}
			if count <= previous {
				t.Errorf("expected fewer notes at easier levels for work %d, got %v", base, counts[1:])
			}
			previous = count
		}
	}
}

func countAttacks(track Track) int {
	count := 0
	for _, event := range track.Events {
		if event.Type == "noteOn" {
			count++
		}
	}
	return count
}
