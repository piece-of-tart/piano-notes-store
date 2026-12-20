//go:build integration

package api_test

import (
	"piano/contracts"
	"testing"
)

func TestSortByFullDuration(t *testing.T) {
	guest := browser(t)
	var previous contracts.Score
	for _, page := range []string{"1", "2"} {
		result := request[catalog](t, guest, "/api/scores?sort=duration&limit=5&page="+page, nil)
		if len(result.Items) != 5 {
			t.Fatalf("page %s: got %d editions", page, len(result.Items))
		}
		for _, item := range result.Items {
			if item.DurationMs <= 0 || item.DurationMs < previous.DurationMs || item.DurationMs == previous.DurationMs && item.ID <= previous.ID {
				t.Fatalf("unstable duration ordering: %s (%d) then %s (%d)", previous.ID, previous.DurationMs, item.ID, item.DurationMs)
			}
			previous = item
		}
	}
}
