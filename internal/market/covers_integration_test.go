//go:build integration

package market

import (
	"errors"
	"testing"

	"github.com/jackc/pgx/v5/pgconn"

	"piano/contracts"
)

func TestCoverMigrationAndReseed(t *testing.T) {
	t.Run("from12", func(t *testing.T) {
		checkCoverMigration(t, "scores_cover_check CHECK (cover BETWEEN 1 AND 12)", 12)
	})
	t.Run("from24", func(t *testing.T) {
		checkCoverMigration(t, "scores_cover_range CHECK (cover BETWEEN 1 AND 24)", 24)
	})
}

func checkCoverMigration(t *testing.T, previousCheck string, previousMax int) {
	f := openFixture(t)
	ctx := t.Context()
	seller, _ := f.as(t, "seller")
	f.simulatePilot(t, `ALTER TABLE scores DROP CONSTRAINT scores_cover_asset,
		ADD CONSTRAINT `+previousCheck)
	publish := func(number, cover int) {
		t.Helper()
		v := contracts.Score{ID: DemoScoreID(number), Title: "Study", Composer: "Tutor", Level: 2,
			Cover: cover, Pages: 1, DurationMs: 20000, PreviewMs: 5000}
		if err := f.PublishDemo(ctx, seller.ID, v, "demo/"+v.ID); err != nil {
			t.Fatal(err)
		}
	}
	publish(19, 7)           // previous default
	publish(21, previousMax) // custom artwork at the old upper bound
	publish(22, 3)           // no new illustration
	publish(47, 11)          // repeated print on a Burgmüller study
	publish(55, 4)           // custom artwork on another study
	publish(110, 2)          // repeated print on a gallery page
	expected := map[int]int{
		19: 24, 21: previousMax, 22: 3, 47: 16, 55: 4, 74: 14, 110: 8,
		120: 14, 121: 19, 122: 23, // New releases on a pre-existing store.
		123: 15, 124: 16, 125: 18, 126: 21, 127: 13,
		194: 25,
	}
	var constraintID uint32
	for range 2 {
		f.migrate(t)
		// A restart must reuse the validated check rather than scan scores again.
		var oid uint32
		if err := f.db.QueryRowContext(ctx, `SELECT oid FROM pg_constraint
			WHERE conrelid='scores'::regclass AND conname='scores_cover_asset'`).Scan(&oid); err != nil {
			t.Fatal(err)
		}
		if constraintID != 0 && oid != constraintID {
			t.Fatal("restart recreated the cover constraint")
		}
		constraintID = oid
		for number, want := range expected {
			publish(number, metadata(t).Cover(number))
			got, err := f.getScore(ctx, nil, DemoScoreID(number))
			if err != nil || got.Cover != want {
				t.Fatalf("demo %d: got %d, want %d, err %v", number, got.Cover, want, err)
			}
		}
	}
	// Replaying an import must respect a moderator's withdrawal.
	_, moderator := f.as(t, "moderator")
	id := DemoScoreID(121)
	f.request(t, "POST", "scores/"+id+"/unlist", `{"reason":"Перепроверка"}`, moderator, 200)
	publish(121, metadata(t).Cover(121))
	f.request(t, "GET", "scores/"+id, "", nil, 404)
	removed, err := f.getScore(ctx, seller, id)
	if err != nil || removed.State != "unlisted" || removed.Cover != expected[121] {
		t.Fatalf("reseed changed withdrawn edition: %+v, %v", removed, err)
	}
	const updateCover = "UPDATE scores SET cover=$1 WHERE id=$2"
	if _, err := f.db.ExecContext(ctx, updateCover, 36, DemoScoreID(19)); err != nil {
		t.Fatal(err)
	}
	for _, invalid := range []int{0, 37} {
		_, err := f.db.ExecContext(ctx, updateCover, invalid, DemoScoreID(19))
		var pgErr *pgconn.PgError
		if !errors.As(err, &pgErr) || pgErr.Code != "23503" || pgErr.ConstraintName != "scores_cover_asset" {
			t.Errorf("expected a cover foreign key violation for %d, got %v", invalid, err)
		}
	}
}
