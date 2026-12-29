package market

import (
	"net/http"
	"net/url"
	"strconv"
	"testing"

	"piano/contracts"
	"piano/internal/media"
)

func TestCoverSelection(t *testing.T) {
	form := url.Values{
		"title": {"Study"}, "composer": {"Tutor"}, "level": {"1"},
		"price": {"100"}, "rights": {"true"},
	}
	for cover := 0; cover <= 25; cover++ {
		form.Set("cover", strconv.Itoa(cover))
		got, err := scoreFields(&http.Request{PostForm: form})
		if cover == 0 || cover == 25 {
			if err == nil {
				t.Errorf("accepted cover %d", cover)
			}
		} else if err != nil || got.Cover != cover {
			t.Errorf("cover %d: got %d, %v", cover, got.Cover, err)
		}
	}
}

func TestDemoCovers(t *testing.T) {
	// Reconstruct the catalogue before the composer pages. Every original
	// print stays in place except repeats by a composer or on a gallery page.
	var previous [120]int
	work := make(map[string]int)
	for n := 1; n < len(previous); n++ {
		previous[n] = (n-1)%12 + 1
	}
	for _, edition := range append(media.Demos(), media.Classics()...) {
		work[DemoScoreID(edition.Number)] = edition.Number
	}
	for i, number := range []int{21, 74, 49, 26, 34, 62, 59, 40, 17, 58, 86, 19} {
		previous[number] = 13 + i
	}
	for _, edition := range media.Arrangements() {
		work[DemoScoreID(edition.Number)] = edition.Base
	}
	repeated := make(map[int]bool)
	for composer, ids := range composerEditions {
		before, after := make(map[int]int), make(map[int]int)
		for _, id := range ids {
			n := work[id]
			if n == 0 {
				t.Fatalf("unknown edition %s for %s", id, composer)
			}
			cover := DemoCover(n)
			if other := after[cover]; other != 0 && other != n {
				t.Errorf("%s: works %d and %d both use print %d", composer, other, n, cover)
			}
			after[cover] = n
			if n >= len(previous) {
				continue // A new release has no previous artwork to preserve.
			}
			old := previous[n]
			if first := before[old]; first != 0 && first != n {
				repeated[n] = true
			} else {
				before[old] = n
			}
		}
	}
	// The finale of the Pathétique shares a default page and the old
	// illustration with Burgmüller's La douce plainte.
	repeated[110] = true
	for n := 1; n < len(previous); n++ {
		got := DemoCover(n)
		if changed := got != previous[n]; got < 1 || got > 24 || changed != repeated[n] {
			t.Errorf("demo %d: cover %d, previous %d, repeated %t", n, got, previous[n], repeated[n])
		}
	}
}

func TestDemoCoversOnCatalogPages(t *testing.T) {
	// With the initial twelve paid scores on their own page, both default
	// and free-only views show the same groups of twelve classical works.
	var seen map[int]int
	for i, piece := range media.Classics() {
		if i%12 == 0 {
			seen = make(map[int]int)
		}
		cover := DemoCover(piece.Number)
		if cover < 1 || cover > 24 {
			t.Errorf("catalogue work %d has invalid cover %d", piece.Number, cover)
		}
		if first := seen[cover]; first != 0 {
			t.Errorf("catalogue works %d and %d both use print %d", first, piece.Number, cover)
		}
		seen[cover] = piece.Number
	}
}

func TestCoverMigrationAndReseed(t *testing.T) {
	f := openFixture(t)
	ctx := t.Context()
	seller, _ := f.as(t, "seller")
	if _, err := f.db.ExecContext(ctx, `ALTER TABLE scores DROP CONSTRAINT scores_cover_range,
		ADD CONSTRAINT scores_cover_check CHECK (cover BETWEEN 1 AND 12)`); err != nil {
		t.Fatal(err)
	}
	publish := func(number, cover int) {
		t.Helper()
		v := contracts.Score{ID: DemoScoreID(number), Title: "Study", Composer: "Tutor", Level: 2,
			Cover: cover, Pages: 1, DurationMs: 20000, PreviewMs: 5000}
		if err := f.PublishDemo(ctx, seller.ID, v, "demo/"+v.ID); err != nil {
			t.Fatal(err)
		}
	}
	publish(19, 7)  // previous default
	publish(21, 2)  // custom artwork
	publish(22, 3)  // no new illustration
	publish(47, 11) // repeated print on a Burgmüller study
	publish(55, 4)  // custom artwork on another study
	publish(110, 2) // repeated print on a gallery page
	expected := map[int]int{
		19: 24, 21: 2, 22: 3, 47: 16, 55: 4, 74: 14, 110: 8,
		120: 14, 121: 19, 122: 23, // New releases on a pre-existing store.
		123: 15, 124: 16, 125: 18, 126: 21, 127: 13,
	}
	for range 2 {
		if err := f.Migrate(ctx); err != nil {
			t.Fatal(err)
		}
		for number, want := range expected {
			publish(number, DemoCover(number))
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
	publish(121, DemoCover(121))
	f.request(t, "GET", "scores/"+id, "", nil, 404)
	removed, err := f.getScore(ctx, seller, id)
	if err != nil || removed.State != "unlisted" || removed.Cover != expected[121] {
		t.Fatalf("reseed changed withdrawn edition: %+v, %v", removed, err)
	}
	for _, invalid := range []int{0, 25} {
		if _, err := f.db.ExecContext(ctx, "UPDATE scores SET cover=$1 WHERE id=$2", invalid, DemoScoreID(19)); err == nil {
			t.Errorf("database accepted cover %d", invalid)
		}
	}
}
