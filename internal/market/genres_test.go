package market

import (
	"slices"
	"testing"

	"piano/contracts"
	"piano/internal/media"
)

func TestDemoGenres(t *testing.T) {
	for _, piece := range append(media.Demos(), media.Classics()...) {
		number := piece.Number
		tags := DemoGenres(number)
		if _, err := publicationGenres(tags); err != nil || len(tags) < 2 {
			t.Errorf("piece %d: invalid tags %v (%v)", number, tags, err)
		}
		if slices.Contains(tags, "classical") != (number >= 13) {
			t.Errorf("piece %d: wrong classical collection membership", number)
		}
	}
	for number, tag := range map[int]string{2: "minimalism", 4: "waltz", 18: "horror", 22: "ragtime", 33: "study", 36: "sonata", 56: "prelude", 76: "dance"} {
		if !slices.Contains(DemoGenres(number), tag) {
			t.Errorf("piece %d: missing %s", number, tag)
		}
	}
}

func TestPublicationGenres(t *testing.T) {
	for _, tags := range [][]string{
		{"unknown"}, {"waltz", "waltz"}, {"calm", ""}, {"waltz,dance"},
		{"waltz", "dance", "lyrical", "calm", "classical", "bright"},
	} {
		if _, err := publicationGenres(tags); err == nil {
			t.Errorf("accepted tags %q", tags)
		}
	}
	if tags, err := publicationGenres(nil); err != nil || tags != nil {
		t.Fatal("omitting tags would clear the selection")
	}
	if tags, err := publicationGenres([]string{""}); err != nil || tags == nil || len(tags) != 0 {
		t.Fatal("explicit empty field did not clear the selection")
	}
}

func TestSellerGenres(t *testing.T) {
	f := openFixture(t)
	_, seller := f.as(t, "seller")
	create := f.postEdition(t, seller, "", "", "Вальс", "100", false, 200, "waltz", "dance")
	f.postEdition(t, seller, create.ID, "", "Вальс", "100", false, 400, "unknown")
	edit := f.postEdition(t, seller, create.ID, "", "Вальс", "200", false, 200)
	if !slices.Equal(create.Genres, []string{"waltz", "dance"}) || !slices.Equal(edit.Genres, create.Genres) {
		t.Fatalf("genres on create and edit: %v, %v", create.Genres, edit.Genres)
	}
	clear := f.postEdition(t, seller, create.ID, "", "Вальс", "200", false, 200, "")
	if clear.Genres == nil || len(clear.Genres) != 0 {
		t.Fatalf("expected [] after clearing genres, got %#v", clear.Genres)
	}
	upload := f.postEdition(t, seller, create.ID, "", "Вальс", "200", true, 200, "waltz", "bright")
	if !slices.Equal(upload.Genres, []string{"waltz", "bright"}) {
		t.Fatalf("tags on replacement files: %v", upload.Genres)
	}
}

func TestCatalogGenreFilter(t *testing.T) {
	f := openFixture(t)
	seller, _ := f.as(t, "seller")
	for i, number := range []int{4, 18, 27, 7} {
		id := string(rune('a' + i))
		v := contracts.Score{ID: id, Title: "Piano", Composer: "Tutor", Level: 1 + i%2, Cover: 1, Price: i * 100, Pages: 1, DurationMs: 5000, PreviewMs: 1250}
		// A repeated seed fills in tags for existing editions.
		if err := f.PublishDemo(t.Context(), seller.ID, v, id); err != nil {
			t.Fatal(err)
		}
		v.Genres = DemoGenres(number)
		if err := f.PublishDemo(t.Context(), seller.ID, v, id); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := f.db.ExecContext(t.Context(), "UPDATE scores SET state='unlisted' WHERE id='d'"); err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		query, ids string
		total      int
	}{
		{"genre=waltz&sort=asc", "ac", 2},
		{"genre=dance&ids=b,c,a,d&sort=selection&limit=1&page=2", "a", 2},
		{"genre=classical&level=1&q=tutor", "c", 1},
		{"genre=dance&maxPrice=0", "a", 1},
		{"genre=horror", "b", 1},
		{"genre=minimalism", "", 0},
	} {
		got := decode[struct {
			Items []contracts.Score
			Total int
		}](t, f.request(t, "GET", "scores?"+test.query, "", nil, 200))
		var ids string
		for _, score := range got.Items {
			ids += score.ID
			if len(score.Genres) < 2 {
				t.Errorf("missing genres for %s", score.ID)
			}
		}
		if ids != test.ids || got.Total != test.total {
			t.Errorf("%s: got %q total %d", test.query, ids, got.Total)
		}
	}
	for _, q := range []string{"unknown", "calm,horror", "waltz&genre=dance"} {
		f.request(t, "GET", "scores?genre="+q, "", nil, 400)
	}
}
