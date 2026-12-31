//go:build integration

package api_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"image/png"
	"net/url"
	"reflect"
	"strconv"
	"strings"
	"testing"
	"time"

	"piano/contracts"
	"piano/internal/media"
	"piano/internal/testseed"
)

type catalog struct {
	Items []contracts.Score `json:"items"`
	Total int               `json:"total"`
}

type link struct {
	URL string `json:"url"`
}

func matchesFixture(raw, expected []byte) bool {
	actual, err := decode[media.Track](raw)
	want, fixtureErr := decode[media.Track](expected)
	return err == nil && fixtureErr == nil && reflect.DeepEqual(want, actual)
}

// Run the contract guard even without a live environment.
func TestRejectMalformedResponses(t *testing.T) {
	example := fixture(t, "preview.json")
	if !matchesFixture(example, example) {
		t.Fatal("invalid fixture")
	}
	var track media.Track
	if err := json.Unmarshal(example, &track); err != nil {
		t.Fatal(err)
	}
	track.Events[len(track.Events)-1].AtMs++
	late, err := json.Marshal(track)
	if err != nil {
		t.Fatal(err)
	}
	for _, bad := range [][]byte{
		late, example[:len(example)-2], fixture(t, "full.json"),
		bytes.Replace(example, []byte(`"atMs"`), []byte(`"t"`), 1),
		bytes.Replace(example, []byte(`"noteOn"`), []byte(`"unknown"`), 1),
	} {
		if matchesFixture(bad, example) {
			t.Fatal("accepted a corrupted MIDI response")
		}
	}
	if _, err := decode[contracts.Score]([]byte(`{"id":"only"}`)); err == nil {
		t.Fatal("incomplete score was accepted")
	}
	if _, err := decode[link]([]byte(`{"url":"a","secret":"b"}`)); err == nil {
		t.Fatal("unexpected response field was accepted")
	}
}

func TestMarketplace(t *testing.T) {
	guest, seller, moderator, buyer, other := browser(t), browser(t), browser(t), browser(t), browser(t)
	for role, account := range map[string]client{"seller": seller, "moderator": moderator} {
		u := request[contracts.User](t, account, "/api/login", fields{"email": role + "@piano.test", "password": "piano-demo"})
		if u.Role != role {
			t.Fatalf("demo role %s missing", role)
		}
	}
	suffix := strconv.FormatInt(time.Now().UnixNano(), 10)
	credentials := fields{"email": suffix + "@piano.test", "password": "piano-demo"}
	user := request[contracts.User](t, buyer, "/api/register", credentials)
	if user.Role != "buyer" || user.ID == "" {
		t.Fatal("unexpected new account")
	}
	other.check(t, "/api/register", fields{"email": "alt" + suffix + "@piano.test", "password": "piano-demo", "role": "seller"}, 400)
	request[contracts.User](t, other, "/api/register", fields{"email": "alt" + suffix + "@piano.test", "password": "piano-demo"})
	other.check(t, "/api/moderation", nil, 403)
	guest.check(t, "/api/library", nil, 401)

	demos := testseed.Editions(t).Originals
	p := publication{composer: "Композитор " + suffix, pdf: demos[0].PDF, midi: fixture(t, "tempo.mid")}
	score := publish(t, guest, seller, moderator, other, p)
	checkPreview(t, guest, score)
	checkPayments(t, buyer, other, seller, score)

	desktop := browser(t)
	if got := request[contracts.User](t, desktop, "/api/login", credentials); got != user {
		t.Fatal("different account after second login")
	}
	checkDownloads(t, desktop, other, user.ID, score.ID, p)
	replace(t, guest, seller, moderator, other, score, demos[1])
	checkDownloads(t, desktop, other, user.ID, score.ID, p)
	desktop.check(t, "/api/logout", fields{}, 200)
	desktop.check(t, "/api/library", nil, 401)
	checkLibrary(t, buyer, score.ID)
}

func publish(t *testing.T, guest, seller, moderator, other client, p publication) contracts.Score {
	t.Helper()
	t.Log("Q2: file limits, failed processing, correction and worker recovery")
	draft := publication{composer: p.composer}.upload(t, seller, "draft")
	p.id = draft.ID
	path := "/api/scores/" + draft.ID
	guest.check(t, path, nil, 404)
	other.check(t, "/api/scores", p.form(t), 403)
	bad := p
	bad.midi = make([]byte, media.MaxMIDIBytes+1)
	seller.check(t, "/api/scores", bad.form(t), 413)
	for _, pair := range []publication{
		{id: p.id, composer: p.composer, pdf: fixture(t, "broken.pdf"), midi: p.midi},
		{id: p.id, composer: p.composer, pdf: p.pdf, midi: fixture(t, "unsupported.mid")},
	} {
		rejected := pair.upload(t, seller, "draft")
		if rejected.Reason == "" || rejected.Pages != 0 {
			t.Fatal("invalid pair not explained")
		}
		seller.check(t, path+"/submit", fields{}, 409)
	}

	t.Log("Q1: review, rejection, resubmission, approval, filtered catalog")
	p.upload(t, seller, "ready")
	seller.transition(t, p.id, "submit", "", "in_review")
	guest.check(t, path, nil, 404)
	other.check(t, path+"/approve", fields{}, 403)
	moderator.check(t, path+"/reject", fields{}, 400)
	moderator.transition(t, p.id, "reject", "Исправьте ноты", "draft")
	p.upload(t, seller, "ready")
	seller.transition(t, p.id, "submit", "", "in_review")
	checkSearch(t, guest, p.composer, "")
	approved := moderator.transition(t, p.id, "approve", "", "published")
	if !strings.Contains(strings.Join(approved.History, " "), "Исправьте ноты") {
		t.Fatal("rejection missing in history")
	}
	checkSearch(t, guest, p.composer, p.id)
	card := request[contracts.Score](t, guest, path, nil)
	if card.Price != 19999 || card.Composer != p.composer || card.State != "published" ||
		card.Pages < 1 || card.Owned || len(card.History) != 0 || card.Reason != "" {
		t.Fatalf("unexpected public score: %+v", card)
	}
	seller.check(t, "/api/scores", p.form(t), 409)
	return card
}

func checkSearch(t *testing.T, guest client, composer, id string) {
	t.Helper()
	path := "/api/scores?q=" + url.QueryEscape(strings.ToLower(composer))
	result := request[catalog](t, guest, path+"&level=2&maxPrice=19999", nil)
	if id == "" {
		if result.Total != 0 || len(result.Items) != 0 {
			t.Fatal("non-public version visible in search")
		}
		return
	}
	if result.Total != 1 || len(result.Items) != 1 || result.Items[0].ID != id {
		t.Fatalf("wrong edition returned: %+v", result)
	}
	for _, filter := range []string{"&level=1", "&maxPrice=19998"} {
		if request[catalog](t, guest, path+filter, nil).Total != 0 {
			t.Fatalf("filter ignored: %s", filter)
		}
	}
}

func checkPreview(t *testing.T, guest client, score contracts.Score) {
	t.Helper()
	t.Log("Q3: tempo, sustain, preview duration, cropped score and guest access")
	prefix := "/api/media/" + score.ID + "/"
	if score.PreviewMs != 2000 || score.DurationMs != 8000 ||
		!matchesFixture(guest.check(t, prefix+"preview.json", nil, 200), fixture(t, "preview.json")) {
		t.Fatal("preview not equal to independent two-second MIDI fixture")
	}
	image := guest.check(t, prefix+"preview.png", nil, 200)
	config, err := png.DecodeConfig(bytes.NewReader(image))
	if err != nil || config.Height != 600 || config.Width <= config.Height {
		t.Fatal("expected top third of a portrait PDF page")
	}
	for _, kind := range []string{"full.json", "pdf", "midi"} {
		guest.check(t, prefix+kind, nil, 403)
	}
}

func checkLibrary(t *testing.T, buyer client, want string) {
	t.Helper()
	books := request[[]contracts.Score](t, buyer, "/api/library", nil)
	if want == "" {
		if len(books) != 0 {
			t.Fatal("library opened before payment")
		}
	} else if len(books) != 1 || books[0].ID != want || !books[0].Owned {
		t.Fatal("library should contain only the purchased edition")
	}
}

func checkPayments(t *testing.T, buyer, other, seller client, score contracts.Score) {
	t.Helper()
	t.Log("Q5: cancellation, invalid signatures and price mismatch")
	create := func(key string) contracts.Order {
		return request[contracts.Order](t, buyer, "/api/orders", fields{"scoreId": score.ID, "key": key})
	}
	cancelled := create("first")
	simulated := request[contracts.Order](t, buyer, "/api/orders/"+cancelled.ID+"/simulate", fields{"status": "cancelled"})
	if simulated.Status != "cancelled" {
		t.Fatal("order not cancelled")
	}
	checkLibrary(t, buyer, "")

	order := create("second")
	if order.Title != score.Title || order.Composer != score.Composer || order.Arranger != score.Arranger ||
		order.Excerpt != score.Excerpt || order.Level != score.Level || order.Pages != score.Pages {
		t.Fatal("checkout does not identify the selected edition")
	}
	if order.ID == cancelled.ID || order.Amount != score.Price || order.Currency != "RUB" ||
		order.ScoreID != score.ID || order.Status != "pending" || order.PaymentURL == "" ||
		create("second") != order || create("second-tab") != order {
		t.Fatal("order mismatch after a repeated request")
	}
	path := "/api/orders/" + order.ID
	other.check(t, path, nil, 404)
	other.check(t, path+"/simulate", fields{"status": "paid"}, 404)
	const endpoint = "/api/payments/webhook"
	bad := webhook(t, order, "paid")
	bad.signature = "incorrect"
	other.check(t, endpoint, bad, 401)
	mismatch := order
	mismatch.Amount++
	other.check(t, endpoint, webhook(t, mismatch, "paid"), 400)
	mismatch = order
	mismatch.Currency = "EUR"
	other.check(t, endpoint, webhook(t, mismatch, "paid"), 400)
	checkLibrary(t, buyer, "")
	buyer.check(t, "/api/media/"+score.ID+"/full.json", nil, 403)
	if request[contracts.Order](t, buyer, path, nil).Status != "pending" {
		t.Fatal("bad webhook changed order status")
	}

	t.Log("Q4: concurrent duplicate callbacks and late failure")
	hook := webhook(t, order, "paid")
	results := make(chan error, 2)
	for range 2 {
		go func() {
			body, err := other.send(endpoint, hook, 200)
			if err == nil {
				var reply struct{ OK bool }
				if json.Unmarshal(body, &reply) != nil || !reply.OK {
					err = fmt.Errorf("unexpected webhook acknowledgement")
				}
			}
			results <- err
		}()
	}
	for range 2 {
		if err := <-results; err != nil {
			t.Fatal(err)
		}
	}
	other.check(t, endpoint, webhook(t, order, "failed"), 200)
	if request[contracts.Order](t, buyer, path, nil).Status != "paid" {
		t.Fatal("paid status lost")
	}
	checkLibrary(t, buyer, score.ID)
	checkLibrary(t, other, "")
	count := 0
	for _, sale := range request[[]contracts.Order](t, seller, "/api/sales", nil) {
		if sale.ScoreID == score.ID {
			if sale.ID != order.ID || sale.Status != "paid" || sale.Amount != score.Price {
				t.Fatal("wrong sale recorded")
			}
			count++
		}
	}
	if count != 1 {
		t.Fatalf("expected one sale, got %d", count)
	}
}

func checkDownloads(t *testing.T, buyer, other client, userID, id string, p publication) {
	t.Helper()
	t.Log("Q6: second device, version access, signed link expiry and renewal")
	checkLibrary(t, buyer, id)
	prefix := "/api/media/" + id + "/"
	if !matchesFixture(buyer.check(t, prefix+"full.json", nil, 200), fixture(t, "full.json")) {
		t.Fatal("full MIDI does not match expected eight-second recording")
	}
	for format, expected := range map[string][]byte{"pdf": p.pdf, "midi": p.midi} {
		path := "/api/download/" + id + "/" + format
		exp := strconv.FormatInt(time.Now().Add(-time.Hour).Unix(), 10)
		sig := signature([]byte(strings.Join([]string{"download", userID, id, format, exp}, ":")))
		buyer.check(t, path+"?exp="+exp+"&sig="+sig, nil, 403)
		url := request[link](t, buyer, prefix+format, nil).URL
		if !strings.HasPrefix(url, path+"?") {
			t.Fatalf("wrong download path for %s", format)
		}
		if !bytes.Equal(buyer.check(t, url, nil, 200), expected) {
			t.Fatalf("wrong %s bytes", format)
		}
		other.check(t, url, nil, 403)
	}
}

func replace(t *testing.T, guest, seller, moderator, other client, old contracts.Score, demo media.Demo) {
	t.Helper()
	t.Log("Q7: replace an edition and unlist, keeping the private original")
	p := publication{workID: old.WorkID, composer: old.Composer, pdf: demo.PDF, midi: demo.MIDI}
	next := p.upload(t, seller, "ready")
	if next.ID == old.ID {
		t.Fatal("replaced a published version in place")
	}
	seller.transition(t, next.ID, "submit", "", "in_review")
	checkSearch(t, guest, p.composer, old.ID)
	moderator.transition(t, next.ID, "approve", "", "published")
	checkSearch(t, guest, p.composer, next.ID)
	guest.check(t, "/api/scores/"+old.ID, nil, 404)
	moderator.transition(t, next.ID, "unlist", "Снято по заявке", "unlisted")
	checkSearch(t, guest, p.composer, "")
	for _, id := range []string{old.ID, next.ID} {
		other.check(t, "/api/orders", fields{"scoreId": id, "key": "removed-" + id}, 404)
	}
}
