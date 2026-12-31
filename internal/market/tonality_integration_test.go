//go:build integration

package market

import (
	"testing"

	"piano/contracts"
)

func TestTonalityMigrationAndReseed(t *testing.T) {
	f := openFixture(t)
	ctx := t.Context()
	owner, seller := f.as(t, "seller")
	base := contracts.Score{ID: DemoScoreID(18), Title: "Клавир", Composer: "Композитор",
		Level: 3, Cover: 1, Pages: 1, DurationMs: 20000, PreviewMs: 5000}
	intro := base
	intro.ID, intro.Level = DemoScoreID(102), 1
	seed := func() {
		t.Helper()
		if err := f.PublishDemo(ctx, owner.ID, base, "demo/"+base.ID); err != nil {
			t.Fatal(err)
		}
		if err := f.PublishDemoArrangement(ctx, owner.ID, intro, "demo/"+intro.ID, base.ID); err != nil {
			t.Fatal(err)
		}
	}
	seed()
	f.simulatePilot(t, "ALTER TABLE scores DROP COLUMN tonality")
	f.migrate(t)
	revision := f.postArrangement(t, seller, "", "1", map[string]string{"workId": intro.ID, "tonality": "Dm"}, 200)
	base.Tonality, intro.Tonality = metadata(t).Tonalities[18], metadata(t).Tonalities[102]
	for range 2 {
		f.migrate(t)
		seed()
		for id, want := range map[string]string{base.ID: "Bm", intro.ID: "Am", revision.ID: "Dm"} {
			v, err := f.getScore(ctx, owner, id)
			if err != nil || v.Tonality != want {
				t.Fatalf("edition %s: got %q, want %q (%v)", id, v.Tonality, want, err)
			}
		}
	}
}
