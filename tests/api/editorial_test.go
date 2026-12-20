//go:build integration

package api_test

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"reflect"
	"strconv"
	"testing"

	"piano/contracts"
)

// Keep the public representation independent of the SQL and validation structs.
type entry struct {
	Kind      string `json:"kind"`
	Slug      string `json:"slug"`
	Title     string `json:"title"`
	AssetID   int    `json:"assetId"`
	AssetKind string `json:"assetKind,omitempty"`
	Position  int    `json:"position"`
	Revision  int    `json:"revision"`
	Archived  bool   `json:"archived"`
	Body      fields `json:"body"`
}

type documents struct {
	Items        []entry  `json:"items"`
	Classics     []fields `json:"classics"`
	Arrangements []fields `json:"arrangements"`
	GuideData    fields   `json:"guideData"`
}

const editorialURL = "/api/editorial"

func checkDocument(t *testing.T, c client, all bool, expected entry) {
	t.Helper()
	path := editorialURL
	if all {
		path += "?all=true"
	}
	catalog := request[documents](t, c, path, nil)
	if catalog.Items == nil || catalog.GuideData == nil || catalog.Arrangements == nil || catalog.Classics == nil {
		t.Fatal("incomplete editorial snapshot")
	}
	count := 0
	expected.AssetKind = "cover"
	for _, v := range catalog.Items {
		if !all && v.Archived {
			t.Fatalf("public snapshot disclosed archived %s/%s", v.Kind, v.Slug)
		}
		if v.Kind != expected.Kind || v.Slug != expected.Slug {
			continue
		}
		count++
		if !reflect.DeepEqual(expected, v) {
			t.Fatalf("wrong published document: got %+v, want %+v", v, expected)
		}
	}
	want := 1
	if expected.Archived && !all {
		want = 0
	}
	if count != want {
		t.Fatalf("%s: %d copies of %s, expected %d", path, count, expected.Slug, want)
	}
}

// Race two different changes based on the same revision. The success response
// must match the public snapshot and the rejected write must leave no revision.
func racePublication(t *testing.T, editor client, base entry) entry {
	t.Helper()
	type result struct {
		status int
		data   []byte
		err    error
	}
	start := make(chan struct{})
	done := make(chan result, 2)
	for _, title := range []string{"Первая правка", "Вторая правка"} {
		candidate := base
		candidate.Title = title
		buf, err := json.Marshal(candidate)
		if err != nil {
			t.Fatal(err)
		}
		req, err := http.NewRequestWithContext(t.Context(), http.MethodPost, editor.base+editorialURL, bytes.NewReader(buf))
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set("Content-Type", "application/json")
		go func() {
			<-start
			response, err := editor.http.Do(req)
			if err != nil {
				done <- result{err: err}
				return
			}
			defer response.Body.Close()
			data, err := io.ReadAll(response.Body)
			done <- result{response.StatusCode, data, err}
		}()
	}
	close(start)
	a, b := <-done, <-done
	if a.err != nil || b.err != nil {
		t.Fatalf("concurrent publication failed: %v, %v", a.err, b.err)
	}
	if b.status == http.StatusOK {
		a, b = b, a
	}
	if a.status != http.StatusOK || b.status != http.StatusConflict {
		t.Fatalf("expected one successful edit and one conflict, got %d and %d", a.status, b.status)
	}
	winner, err := decode[entry](a.data)
	if err != nil || winner.Revision != base.Revision+1 || winner.AssetID != base.AssetID ||
		(winner.Title != "Первая правка" && winner.Title != "Вторая правка") {
		t.Fatalf("unexpected winning edit: %+v, %v", winner, err)
	}
	return winner
}

func TestEditorialPublication(t *testing.T) {
	guest, seller, editor := browser(t), browser(t), browser(t)
	for role, c := range map[string]client{"seller": seller, "moderator": editor} {
		request[contracts.User](t, c, "/api/login", fields{"email": role + "@piano.test", "password": "piano-demo"})
	}
	var suffix [8]byte
	rand.Read(suffix[:])
	image := uploadReadyImage(t, editor, imageUpload(t))
	path := "/api/assets/" + strconv.Itoa(image.ID)
	first := entry{
		Kind: "article", Slug: "story-" + hex.EncodeToString(suffix[:]), Title: "Проверка редакции", AssetID: image.ID, Position: 999,
		Body: fields{
			"category": "Практика", "linkLabel": "На слух", "alt": "Иллюстрация", "lead": "Вступление",
			"listening": "К прослушиванию", "numbers": []any{1, demoID(2)},
			"sections": []fields{{"heading": "План занятия", "text": []string{"Первая строка", "Вторая строка"}, "edition": demoID(2)}},
		},
	}
	rollback := editorialURL + "/article/" + first.Slug + "/rollback"
	guest.check(t, editorialURL, first, 401)
	seller.check(t, editorialURL, first, 403)
	seller.check(t, editorialURL+"?all=true", nil, 403)
	seller.check(t, rollback, fields{"revision": 2}, 403)
	created := request[entry](t, editor, editorialURL, first)
	if created.Revision != 1 || created.Title != first.Title || created.AssetID != first.AssetID {
		t.Fatalf("wrong initial publication: %+v", created)
	}
	editor.check(t, editorialURL, first, 409)
	editor.check(t, path+"/delete", payload{}, 409)
	checkDocument(t, guest, false, created)

	changed := created
	changed.AssetID = 1
	winner := racePublication(t, editor, changed)
	checkDocument(t, guest, false, winner)

	// A historical image can be in the trash. A rollback must fail cleanly
	// without consuming a revision until the original image is restored.
	editor.check(t, path+"/delete", payload{}, 200)
	editor.check(t, rollback, fields{"revision": winner.Revision}, 400)
	checkDocument(t, guest, false, winner)
	editor.check(t, path+"/restore", payload{}, 200)
	restored := request[entry](t, editor, rollback, fields{"revision": winner.Revision})
	if restored.Revision != 3 || restored.Title != created.Title || restored.AssetID != image.ID || !reflect.DeepEqual(restored.Body, created.Body) {
		t.Fatalf("rollback did not restore the first revision: %+v", restored)
	}
	editor.check(t, rollback, fields{"revision": winner.Revision}, 409)
	editor.check(t, editorialURL, winner, 409)
	checkDocument(t, guest, false, restored)

	restored.Archived = true
	archived := request[entry](t, editor, editorialURL, restored)
	if !archived.Archived || archived.Revision != 4 {
		t.Fatal("archive did not publish a new revision")
	}
	checkDocument(t, guest, false, archived)
	checkDocument(t, editor, true, archived)
	editor.check(t, path+"/delete", payload{}, 409)
	used := request[libraryImage](t, editor, path, nil)
	if len(used.Uses) != 1 || used.Uses[0].Type != "editorial" || used.Uses[0].URL != "/admin?tab=article&slug="+first.Slug {
		t.Fatalf("archived article lost its image usage: %+v", used.Uses)
	}
	archived.AssetID = 1
	request[entry](t, editor, editorialURL, archived)
	editor.check(t, path+"/delete", payload{}, 200)
}
