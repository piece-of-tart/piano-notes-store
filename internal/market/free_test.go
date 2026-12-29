package market

import (
	"database/sql"
	"errors"
	"testing"

	"piano/contracts"
)

func TestFreeEditionAccess(t *testing.T) {
	f := openFixture(t)
	ctx := t.Context()
	owner, seller := f.as(t, "seller")
	buyer, account := f.as(t, "buyer")
	_, moderator := f.as(t, "moderator")

	// Reproduce the constraint on a pilot database before adding free scores.
	if _, err := f.db.ExecContext(ctx, `ALTER TABLE scores DROP CONSTRAINT scores_price_range,
		ADD CONSTRAINT scores_price_check CHECK (price BETWEEN 1 AND 100000000)`); err != nil {
		t.Fatal(err)
	}
	if err := f.Migrate(ctx); err != nil {
		t.Fatal(err)
	}
	score := contracts.Score{ID: "free", Title: "Study", Composer: "Tutor", Level: 1, Cover: 1, Pages: 1, DurationMs: 20000, PreviewMs: 5000}
	if err := f.PublishDemo(ctx, owner.ID, score, "demo/free"); err != nil {
		t.Fatal(err)
	}
	f.postEdition(t, seller, "", "", "Study", "0", false, 400)
	for _, viewer := range []*contracts.User{nil, buyer} {
		if prefix, full, err := f.Access(ctx, viewer, score.ID); err != nil || !full || prefix != "demo/free" {
			t.Fatalf("published free score access = %q, %t, %v", prefix, full, err)
		}
	}
	f.request(t, "POST", "orders", `{"scoreId":"free","key":"test"}`, account, 400)
	if orders := decode[[]contracts.Order](t, f.request(t, "GET", "orders", "", account, 200)); len(orders) != 0 {
		t.Fatal("free access created an order")
	}
	f.request(t, "POST", "scores/free/unlist", `{"reason":"test"}`, moderator, 200)
	for _, viewer := range []*contracts.User{nil, buyer} {
		if _, full, err := f.Access(ctx, viewer, score.ID); !errors.Is(err, sql.ErrNoRows) || full {
			t.Fatalf("unlisted free score access = %t, %v", full, err)
		}
	}
	f.request(t, "GET", "scores/free", "", account, 404)
	f.request(t, "GET", "scores/free", "", seller, 200)
}
