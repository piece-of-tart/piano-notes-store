//go:build integration

package api_test

import (
	"bytes"
	"fmt"
	"testing"

	"piano/contracts"
	"piano/internal/media"
	"piano/internal/testseed"
)

func demoID(number int) string {
	return fmt.Sprintf("10000000-0000-4000-8000-%012d", number)
}

func TestFreeCatalog(t *testing.T) {
	guest := browser(t)
	seed := testseed.Editions(t)
	paid, free := seed.Originals, seed.Classics
	first := request[catalog](t, guest, "/api/scores", nil)
	if want := len(paid) + len(free); first.Total != want || len(first.Items) != 12 {
		t.Fatalf("expected %d works and a page of 12, got %d and %d", want, first.Total, len(first.Items))
	}
	firstIDs := map[string]media.Demo{}
	for _, d := range paid {
		firstIDs[demoID(d.Number)] = d
	}
	for _, score := range first.Items {
		d, ok := firstIDs[score.ID]
		if !ok || score.Owned || score.Price != d.Price || score.Level != d.Level {
			t.Fatalf("unexpected preview %s on the first page", score.ID)
		}
		delete(firstIDs, score.ID)
	}

	// Force pagination even on the first release. Each grouped work must
	// occur exactly once, under its primary edition, across all pages.
	expected := make(map[string]media.Demo, len(free))
	for _, d := range free {
		expected[demoID(d.Number)] = d
	}
	const limit = 50
	var piece contracts.Score
	levels := map[int]bool{}
	for offset := 0; offset < len(free); offset += limit {
		path := fmt.Sprintf("/api/scores?maxPrice=0&limit=%d&page=%d", limit, offset/limit+1)
		result := request[catalog](t, guest, path, nil)
		if result.Total != len(free) || len(result.Items) != min(limit, len(free)-offset) {
			t.Fatalf("%s: got %d of %d, expected %d free works", path, len(result.Items), result.Total, len(free))
		}
		for _, score := range result.Items {
			d, ok := expected[score.ID]
			if !ok || d.Level != score.Level || d.Title != score.Title || d.Composer != score.Composer {
				t.Fatalf("unexpected or repeated free edition %s", score.ID)
			}
			delete(expected, score.ID)
			if score.Price != 0 || !score.Owned || score.Pages < 1 || score.DurationMs <= 0 {
				t.Fatalf("incomplete free edition %s", score.ID)
			}
			levels[score.Level] = true
		}
		if offset == 0 {
			piece = result.Items[0]
		}
	}
	if !levels[1] || !levels[2] || !levels[3] {
		t.Fatalf("missing difficulty levels in free selection: %v", levels)
	}

	buyer := browser(t)
	request[contracts.User](t, buyer, "/api/login", fields{"email": "buyer@piano.test", "password": "piano-demo"})
	prefix := "/api/media/" + piece.ID + "/"
	for _, listener := range []client{guest, buyer} {
		track := request[media.Track](t, listener, prefix+"full.json", nil)
		if len(track.Events) == 0 || track.DurationMs != piece.DurationMs {
			t.Fatal("missing full playback for a free edition")
		}
		for format, magic := range map[string]string{"pdf": "%PDF-", "midi": "MThd"} {
			path := request[link](t, listener, prefix+format, nil).URL
			if !bytes.HasPrefix(listener.check(t, path, nil, 200), []byte(magic)) {
				t.Fatalf("invalid free %s", format)
			}
			listener.check(t, path+"bad", nil, 403)
		}
	}
}
