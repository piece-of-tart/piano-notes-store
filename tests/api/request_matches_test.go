//go:build integration

package api_test

import (
	"bytes"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"piano/contracts"
	"piano/internal/media"
	"piano/internal/testseed"
)

func matchBuyer(t *testing.T) (client, string) {
	t.Helper()
	c := browser(t)
	user := request[contracts.User](t, c, "/api/register", fields{
		"email": fmt.Sprintf("match-%d@piano.test", time.Now().UnixNano()), "password": "piano-demo",
	})
	return c, user.ID
}

func readMatches(t *testing.T, c client, account string, want int) []contracts.RequestMatch {
	t.Helper()
	req, err := http.NewRequestWithContext(t.Context(), http.MethodGet, c.base+"/api/requests/matches", nil)
	if err != nil {
		t.Fatal(err)
	}
	if account != "" {
		req.Header.Set("X-Piano-Account", account)
	}
	res, err := c.http.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	if cache := res.Header.Get("Cache-Control"); res.StatusCode != want || !strings.Contains(cache, "no-store") {
		t.Fatalf("matches: got %d with %q, want %d with no-store", res.StatusCode, cache, want)
	}
	raw, err := io.ReadAll(res.Body)
	if err != nil {
		t.Fatal(err)
	}
	if want != http.StatusOK {
		failure, err := decode[struct {
			Error string `json:"error"`
		}](raw)
		if err != nil || failure.Error == "" {
			t.Fatalf("expected only a public error message: %v", err)
		}
		return nil
	}
	// Strict wire comparison also rejects extra account, history and storage fields.
	rows, err := decode[[]contracts.RequestMatch](raw)
	if err != nil || rows == nil {
		t.Fatalf("invalid matches response: %v", err)
	}
	return rows
}

func checkMatch(t *testing.T, got contracts.RequestMatch, wanted contracts.PieceRequest, status string, scores []contracts.Score) {
	t.Helper()
	if got.Request != wanted || got.Status != status || got.Total != len(scores) ||
		got.Editions == nil || len(got.Editions) != min(6, len(scores)) {
		t.Fatalf("expected %s and %d editions for %+v, got %+v", status, len(scores), wanted, got)
	}
	expected := map[string]contracts.RequestEdition{}
	for _, s := range scores {
		expected[s.ID] = contracts.RequestEdition{
			ID: s.ID, Title: s.Title, Composer: s.Composer, Arranger: s.Arranger, Level: s.Level,
			Excerpt: s.Excerpt, Pages: s.Pages, Price: s.Price,
		}
	}
	for _, e := range got.Editions {
		if want, ok := expected[e.ID]; !ok || want != e {
			t.Fatalf("unexpected or repeated edition %+v for %+v, expected %+v", e, wanted, want)
		}
		delete(expected, e.ID)
	}
}

func TestRequestMatches(t *testing.T) {
	buyer, id := matchBuyer(t)
	other, otherID := matchBuyer(t)
	guest := browser(t)
	readMatches(t, guest, id, 401)
	readMatches(t, buyer, "", 409)
	readMatches(t, buyer, otherID, 409)
	if len(readMatches(t, buyer, id, 200)) != 0 {
		t.Fatal("new account has matches")
	}

	// Keep the expected IDs independent of search aliases, catalog pages and work grouping.
	const elise = "К Элизе, WoO 59"
	const beethoven = "Людвиг ван Бетховен"
	const hall = "В пещере горного короля"
	const grieg = "Эдвард Григ"
	const prelude = "Прелюдия ми минор, соч. 28 № 4"
	const chopin = "Фридерик Шопен"
	cases := []struct {
		title, artist string
		level         int
		status        string
		editions      []int
	}{
		{"Лунная дорожка", "Анна Ветрова", 2, "exact", []int{1}},
		{"  К   ЭЛИЗЕ,\u00a0WoO 59 ", "людвиг ван  бетховен", 1, "excerpt", []int{101}},
		{elise, beethoven, 2, "exact", []int{13}},
		{elise, beethoven, 3, "options", []int{13, 101}},
		{"Für Elise", beethoven, 1, "none", nil},
		{"К Элизе, WoO 5", beethoven, 1, "none", nil},
		{hall, grieg, 1, "excerpt", []int{102}},
		{hall, grieg, 2, "exact", []int{103}},
		{hall, grieg, 3, "exact", []int{18}},
		{hall, "Григ", 3, "options", []int{18, 102, 103}},
		{prelude, chopin, 1, "exact", []int{128}},
		{prelude, chopin, 2, "exact", []int{16}},
		{"Прелюдия ми минор, соч. 28 № 40", chopin, 2, "none", nil},
		{"Гре\u0308зы, соч. 15 № 7", "Роберт Шуман", 2, "exact", []int{19}},
		{"Грезы, соч. 15 № 7", "Роберт Шуман", 2, "none", nil},
		{"Полонез соль минор, BWV Anh. 119", "Неизвестный автор", 1, "options", []int{32}},
		{"Sun Flower Slow Drag", "Скотт Джоплин", 3, "options", []int{117}},
		{"Sun Flower Slow Drag", "Скотт Джоплин и Скотт Хейден", 3, "exact", []int{117}},
		{"Восьмитактовое упражнение № 1, соч. 821", "Карл Черни", 2, "exact", []int{127}},
		{"%", "Любой автор", 1, "none", nil},
	}
	var ids []string
	for _, tc := range cases {
		request[[]contracts.PieceRequest](t, buyer, "/api/requests", fields{
			"action": "add", "title": tc.title, "artist": tc.artist, "level": tc.level,
		})
		for _, n := range tc.editions {
			if !slices.Contains(ids, demoID(n)) {
				ids = append(ids, demoID(n))
			}
		}
	}
	entries := request[[]contracts.PieceRequest](t, buyer, "/api/requests", nil)
	if len(entries) != 20 {
		t.Fatalf("expected 20 requests, got %d", len(entries))
	}
	retry := fields{"action": "add", "title": elise, "artist": beethoven, "level": 1}
	if got := request[[]contracts.PieceRequest](t, buyer, "/api/requests", retry); !slices.Equal(got, entries) {
		t.Fatal("retry changed the request list at the account limit")
	}
	buyer.check(t, "/api/requests", fields{"action": "add", "title": "Лишняя заявка", "artist": grieg, "level": 1}, 400)
	editions := map[string]contracts.Score{}
	for _, s := range request[catalog](t, guest, "/api/scores?limit=100&ids="+strings.Join(ids, ","), nil).Items {
		editions[s.ID] = s
	}
	got := readMatches(t, buyer, id, 200)
	if len(got) != len(entries) || len(editions) != len(ids) {
		t.Fatalf("got %d matches and %d/%d reference editions", len(got), len(editions), len(ids))
	}
	for i, m := range got {
		tc := cases[len(cases)-1-i]
		var scores []contracts.Score
		for _, n := range tc.editions {
			scores = append(scores, editions[demoID(n)])
		}
		checkMatch(t, m, entries[i], tc.status, scores)
	}
	readMatches(t, other, id, 409)
	if len(readMatches(t, other, otherID, 200)) != 0 {
		t.Fatal("matches leaked to another account")
	}
	own := request[[]contracts.PieceRequest](t, other, "/api/requests", retry)
	second := readMatches(t, other, otherID, 200)
	if len(second) != 1 || len(own) != 1 || slices.ContainsFunc(entries, func(e contracts.PieceRequest) bool { return e.ID == own[0].ID }) {
		t.Fatal("same piece requested by two buyers must have independent request IDs")
	}
	checkMatch(t, second[0], own[0], "excerpt", []contracts.Score{editions[demoID(101)]})
	request[[]contracts.PieceRequest](t, other, "/api/requests", fields{"action": "remove", "id": own[0].ID})
	if len(readMatches(t, other, otherID, 200)) != 0 || !reflect.DeepEqual(got, readMatches(t, buyer, id, 200)) ||
		!slices.Equal(entries, request[[]contracts.PieceRequest](t, buyer, "/api/requests", nil)) {
		t.Fatal("checking or removing a match mutated another request")
	}
}

// An exact request must lead to the requested level even if both scores
// have the same title, composer, key, page count and full-length status.
func TestTeachingRequestDownloads(t *testing.T) {
	guest := browser(t)
	for batch := range slices.Chunk(testseed.Editions(t).Arrangements, 20) {
		buyer, account := matchBuyer(t)
		type expected struct {
			edition media.Demo
			request contracts.PieceRequest
		}
		byID := map[string]expected{}
		for _, d := range batch {
			items := request[[]contracts.PieceRequest](t, buyer, "/api/requests", fields{
				"action": "add", "title": d.Title, "artist": d.Composer, "level": d.Level,
			})
			if len(items) != len(byID)+1 {
				t.Fatalf("missing request for teaching edition %d", d.Number)
			}
			byID[items[0].ID] = expected{d, items[0]}
		}
		for _, m := range readMatches(t, buyer, account, 200) {
			want, ok := byID[m.Request.ID]
			if !ok {
				t.Fatalf("unknown or repeated request %s", m.Request.ID)
			}
			delete(byID, m.Request.ID)
			d := want.edition
			id := demoID(d.Number)
			score := request[contracts.Score](t, guest, "/api/scores/"+id, nil)
			status := "exact"
			if d.Excerpt {
				status = "excerpt"
			}
			checkMatch(t, m, want.request, status, []contracts.Score{score})
			if !score.Owned || score.Price != 0 || score.Excerpt != d.Excerpt || score.Level != d.Level {
				t.Fatalf("guest access or edition mismatch for %s", id)
			}
			for format, original := range map[string][]byte{"pdf": d.PDF, "midi": d.MIDI} {
				url := request[link](t, guest, "/api/media/"+id+"/"+format, nil).URL
				if !bytes.Equal(guest.check(t, url, nil, 200), original) {
					t.Fatalf("wrong %s file for teaching edition %d", format, d.Number)
				}
			}
		}
		if len(byID) != 0 {
			t.Fatalf("missing %d teaching editions from the request list", len(byID))
		}
	}
}

func TestRequestMatchesPublication(t *testing.T) {
	buyer, id := matchBuyer(t)
	seller, moderator := browser(t), browser(t)
	for role, c := range map[string]client{"seller": seller, "moderator": moderator} {
		request[contracts.User](t, c, "/api/login", fields{"email": role + "@piano.test", "password": "piano-demo"})
	}
	title := fmt.Sprintf("Сюита № %d", time.Now().UnixNano())
	const artist = "Сёстры Юнг"
	const other = "Другой композитор"
	var entries []contracts.PieceRequest
	for _, name := range []string{artist, other, "Ещё один автор"} {
		entries = request[[]contracts.PieceRequest](t, buyer, "/api/requests", fields{
			"action": "add", "title": title, "artist": name, "level": 2,
		})
	}
	// Use independent works with the same title. Only these temporary editions
	// will be unlisted. No seeded edition or other seller's work is changed.
	p := publication{composer: "Се\u0308стры\u202f  Юнг", pdf: testseed.Editions(t).Originals[0].PDF, midi: fixture(t, "tempo.mid")}
	var published []contracts.Score
	for i := 0; i < 8; i++ {
		if i == 7 {
			p.composer = other
		}
		draft := p.upload(t, seller, "ready")
		var body bytes.Buffer
		form := multipart.NewWriter(&body)
		for k, v := range map[string]string{
			"id": draft.ID, "title": title, "composer": p.composer,
			"level": "2", "price": "25000", "rights": "true",
		} {
			if err := form.WriteField(k, v); err != nil {
				t.Fatal(err)
			}
		}
		if err := form.Close(); err != nil {
			t.Fatal(err)
		}
		request[contracts.Score](t, seller, "/api/scores", payload{body: body.Bytes(), contentType: form.FormDataContentType()})
		seller.transition(t, draft.ID, "submit", "", "in_review")
		if i == 0 {
			rows := readMatches(t, buyer, id, 200)
			if len(rows) != len(entries) {
				t.Fatal("review changed the number of requests")
			}
			for j, m := range rows {
				checkMatch(t, m, entries[j], "none", nil)
			}
		}
		published = append(published, moderator.transition(t, draft.ID, "approve", "", "published"))
	}
	rows := readMatches(t, buyer, id, 200)
	if len(rows) != 3 || !reflect.DeepEqual(rows, readMatches(t, buyer, id, 200)) {
		t.Fatal("unstable or incomplete results for many editions")
	}
	checkMatch(t, rows[0], entries[0], "options", published)
	checkMatch(t, rows[1], entries[1], "exact", published[7:])
	checkMatch(t, rows[2], entries[2], "options", published[:7])
	for i := len(published) - 1; i >= 0; i-- {
		moderator.transition(t, published[i].ID, "unlist", "Проверка завершена", "unlisted")
		if i > 1 {
			continue
		}
		rows = readMatches(t, buyer, id, 200)
		if len(rows) != len(entries) {
			t.Fatal("unlisting changed the number of requests")
		}
		for j, m := range rows {
			status := "none"
			if i == 1 {
				status = "options"
				if entries[j].Artist == artist {
					status = "exact"
				}
			}
			checkMatch(t, m, entries[j], status, published[:i])
		}
	}
}
