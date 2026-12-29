package market

import (
	"maps"
	"net/http"
	"testing"

	"piano/contracts"
)

func TestChooseMoods(t *testing.T) {
	// A greedy pick for the first two tags would force an avoidable repeat
	// for bright. Horror has only one choice and must still be represented.
	options := map[string][]string{
		"calm": {"a", "b"}, "lyrical": {"b", "c"}, "bright": {"a"}, "horror": {"a"},
	}
	want := map[string]string{"calm": "b", "lyrical": "c", "bright": "a", "horror": "a"}
	if got := chooseMoods(options); !maps.Equal(got, want) {
		t.Fatalf("mood assignments %v, want %v", got, want)
	}
}

func TestMoodExamplesFollowEditionAccess(t *testing.T) {
	f := openFixture(t)
	ctx := t.Context()
	seller, staff := f.as(t, "seller")
	_, owner := f.as(t, "buyer")
	publish := func(id, parent string, level, price int, genres ...string) {
		t.Helper()
		score := contracts.Score{ID: id, Title: "Study", Composer: "A", Pages: 1, Level: level,
			Price: price, Cover: 1, DurationMs: 20000, PreviewMs: 5000, Genres: genres}
		if err := f.PublishDemoArrangement(ctx, seller.ID, score, id, parent); err != nil {
			t.Fatal(err)
		}
	}
	publish("main", "", 3, 500, "calm", "study")
	publish("easy", "main", 1, 0, "calm", "bright", "study")
	examples := func(user *http.Cookie, filters string) map[string]contracts.Score {
		t.Helper()
		w := f.request(t, "GET", "scores?moodExamples=true&genre=study"+filters, "", user, 200)
		return decode[struct{ MoodExamples map[string]contracts.Score }](t, w).MoodExamples
	}
	// Prefer the original for calm, but only the other edition carries bright.
	guest := examples(nil, "")
	if len(guest) != 2 || guest["calm"].ID != "main" || guest["calm"].Owned ||
		guest["bright"].ID != "easy" || !guest["bright"].Owned {
		t.Fatalf("wrong guest versions: %+v", guest)
	}
	if !examples(staff, "")["calm"].Owned || examples(owner, "")["calm"].Owned {
		t.Fatal("incorrect seller or buyer access")
	}
	if got := examples(nil, "&maxPrice=0"); got["calm"].ID != "easy" || got["bright"].ID != "easy" {
		t.Fatalf("price filter applied after grouping: %+v", got)
	}
	order := decode[contracts.Order](t, f.request(t, "POST", "orders", `{"scoreId":"main","key":"mood"}`, owner, 200))
	f.request(t, "POST", "orders/"+order.ID+"/simulate", `{"status":"paid"}`, owner, 200)
	if !examples(owner, "")["calm"].Owned || examples(nil, "")["calm"].Owned {
		t.Fatal("buyer and guest access must remain independent after purchase")
	}
	if _, err := f.db.ExecContext(ctx, "UPDATE scores SET state='unlisted' WHERE id='main'"); err != nil {
		t.Fatal(err)
	}
	for _, viewer := range []*http.Cookie{nil, owner, staff} {
		if got := examples(viewer, "&ids=main"); len(got) != 0 {
			t.Fatalf("withdrawn score in mood examples: %+v", got)
		}
	}
}
