//go:build integration

package market

import (
	"encoding/json"
	"testing"

	"piano/contracts"
)

// The second connection withdraws this score between the catalog queries.
func TestCatalogSnapshotDuringWithdrawal(t *testing.T) {
	f := openFixture(t)
	ctx := t.Context()
	seller, _ := f.as(t, "seller")
	v := contracts.Score{ID: "edition", Title: "Waltz", Composer: "A", Tonality: "Db", Pages: 1, Level: 1,
		Cover: 1, DurationMs: 20000, PreviewMs: 5000, Genres: []string{"waltz", "lyrical"}}
	if err := f.PublishDemo(ctx, seller.ID, v, v.ID); err != nil {
		t.Fatal(err)
	}
	tx, err := f.catalogSnapshot(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	terms, tones := searchTerms("")
	args := []any{terms, 0, 100000000, []string{}, "waltz", "{}", -1, -1, 0, 0, false, []string{}, "", tones}
	totals, err := catalogTotals(ctx, tx, catalogFilter, args, "lyrical", true, true)
	var counts, keys map[string]int
	if err != nil || totals.total != 1 || json.Unmarshal(totals.genres, &counts) != nil || counts["lyrical"] != 1 ||
		json.Unmarshal(totals.tonalities, &keys) != nil || keys["Db"] != 1 || keys["major"] != 1 {
		t.Fatalf("unexpected totals: %+v %v", totals, err)
	}
	if _, err := f.db.ExecContext(ctx, "UPDATE scores SET state='unlisted' WHERE id=$1", v.ID); err != nil {
		t.Fatal(err)
	}
	filter := catalogFilter + " AND " + matchesTonality
	examples, err := catalogMoodExamples(ctx, tx, nil, filter, args)
	if err != nil || len(examples) != 1 || examples["lyrical"].ID != v.ID {
		t.Fatalf("examples disagree with the original snapshot: %v %v", examples, err)
	}
	items, err := queryScores(ctx, tx, nil, filter, args...)
	if err != nil || len(items) != totals.total || items[0].ID != v.ID {
		t.Fatalf("page disagrees with its total: %v %v", items, err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	after, err := f.scores(ctx, nil, filter, args...)
	if err != nil || len(after) != 0 {
		t.Fatalf("subsequent read still returns withdrawn edition: %v %v", after, err)
	}
}
