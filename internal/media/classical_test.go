package media

import (
	"bytes"
	"crypto/sha256"
	"testing"
)

func TestClassicalCatalog(t *testing.T) {
	pieces := Classics()
	if len(pieces) < 128 {
		t.Fatalf("got %d classical editions", len(pieces))
	}
	entries, err := demos.ReadDir("classical")
	if err != nil || len(entries) != 2*len(pieces)+1 { // PDF, MIDI and a shared manifest
		t.Fatalf("found %d embedded files for %d editions: %v", len(entries), len(pieces), err)
	}
	numbers, sources := map[int]bool{}, map[int]bool{}
	for _, d := range append(Demos(), Arrangements()...) {
		numbers[d.Number] = true
	}
	titles := map[string]bool{}
	files := map[[32]byte]int{}
	for _, d := range pieces {
		if d.Number <= 0 || numbers[d.Number] {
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
