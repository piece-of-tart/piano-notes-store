package media

import (
	"bytes"
	"crypto/sha256"
	"testing"
)

func TestClassicalCatalog(t *testing.T) {
	pieces := Classics()
	if len(pieces) != 110 {
		t.Fatalf("got %d classical editions", len(pieces))
	}
	numbers, sources := map[int]bool{}, map[int]bool{}
	titles := map[string]bool{}
	files := map[[32]byte]int{}
	for _, d := range pieces {
		if d.Number < 13 || d.Number > 127 || (d.Number >= 101 && d.Number <= 105) || numbers[d.Number] {
			t.Fatalf("invalid or reused catalog number %d", d.Number)
		}
		numbers[d.Number] = true
		if d.Source == "" || d.Mutopia <= 0 || sources[d.Mutopia] {
			t.Errorf("%d: missing or repeated source %d", d.Number, d.Mutopia)
		}
		sources[d.Mutopia] = true
		key := d.Composer + " · " + d.Title
		if d.Composer == "" || d.Title == "" || titles[key] || d.Level < 1 || d.Level > 3 {
			t.Errorf("%d: missing, repeated or invalid metadata for %s", d.Number, key)
		}
		titles[key] = true
		for _, data := range [][]byte{d.PDF, d.MIDI} {
			hash := sha256.Sum256(data)
			if other, ok := files[hash]; ok {
				t.Errorf("%d repeats a file from %d", d.Number, other)
			}
			files[hash] = d.Number
		}
		if !bytes.HasPrefix(d.PDF, []byte("%PDF-")) || len(d.PDF) > MaxPDFBytes {
			t.Errorf("%d: invalid PDF", d.Number)
		}
		track, err := parseMIDI(d.MIDI)
		if err != nil || !hasSound(track) {
			t.Errorf("%d: missing or invalid music: %v", d.Number, err)
		}
	}
}
