//go:build integration

// Package api_test exercises the pilot through its public HTTP interface.
// Set PIANO_TEST_URL only for a disposable database and bucket with demo accounts.
package api_test

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/cookiejar"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	"piano/contracts"
)

type fields map[string]any

type client struct {
	base string
	http *http.Client
}

func browser(t *testing.T) client {
	t.Helper()
	base := strings.TrimRight(os.Getenv("PIANO_TEST_URL"), "/")
	if base == "" {
		t.Fatal("missing sandbox configuration: run make integration")
	}
	jar, err := cookiejar.New(nil)
	if err != nil {
		t.Fatal(err)
	}
	return client{base, &http.Client{Timeout: 20 * time.Second, Jar: jar}}
}

func fixture(t *testing.T, name string) []byte {
	t.Helper()
	body, err := os.ReadFile("../fixtures/" + name)
	if err != nil {
		t.Fatal(err)
	}
	return body
}

func signature(body []byte) string {
	secret := os.Getenv("SIM_SECRET")
	if secret == "" {
		secret = "local-demo-simulator-secret"
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	return hex.EncodeToString(mac.Sum(nil))
}

type payload struct {
	body                   []byte
	contentType, signature string
}

func (c client) send(path string, input any, want int) ([]byte, error) {
	method := http.MethodPost
	var p payload
	switch v := input.(type) {
	case nil:
		method = http.MethodGet
	case payload:
		p = v
	default:
		var err error
		p.body, err = json.Marshal(v)
		if err != nil {
			return nil, err
		}
		p.contentType = "application/json"
	}
	req, err := http.NewRequest(method, c.base+path, bytes.NewReader(p.body))
	if err != nil {
		return nil, err
	}
	if p.contentType != "" {
		req.Header.Set("Content-Type", p.contentType)
	}
	if p.signature != "" {
		req.Header.Set("X-Signature", p.signature)
	}
	r, err := c.http.Do(req)
	if err != nil {
		return nil, err
	}
	defer r.Body.Close()
	b, err := io.ReadAll(r.Body)
	if err != nil {
		return nil, err
	}
	if r.StatusCode != want {
		return nil, fmt.Errorf("%s %s: got %d, want %d (%.160s)", method, req.URL.Path, r.StatusCode, want, b)
	}
	if want >= 400 {
		var failure struct{ Error string }
		if json.Unmarshal(b, &failure) != nil || failure.Error == "" {
			return nil, fmt.Errorf("%s %s: expected user-facing error", method, req.URL.Path)
		}
	}
	return b, nil
}

func (c client) check(t *testing.T, path string, input any, status int) []byte {
	t.Helper()
	b, err := c.send(path, input, status)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

// A typed Unmarshal alone would silently accept an absent required field and
// drop unknown data such as an internal storage prefix. Compare the wire shape
// to the canonical contract, ignoring insignificant whitespace and key order.
func decode[T any](raw []byte) (T, error) {
	var v T
	if err := json.Unmarshal(raw, &v); err != nil {
		return v, err
	}
	canonical, err := json.Marshal(v)
	if err != nil {
		return v, err
	}
	var wire, model any
	if err = json.Unmarshal(raw, &wire); err != nil {
		return v, err
	}
	if err = json.Unmarshal(canonical, &model); err != nil {
		return v, err
	}
	if !reflect.DeepEqual(wire, model) {
		return v, fmt.Errorf("response fields differ from %T", v)
	}
	return v, nil
}

func request[T any](t *testing.T, c client, path string, input any) T {
	t.Helper()
	v, err := decode[T](c.check(t, path, input, http.StatusOK))
	if err != nil {
		t.Fatalf("%s: %v", path, err)
	}
	return v
}

type publication struct {
	id, workID, composer string
	pdf, midi            []byte
	tonalities           []string
}

func (p publication) form(t *testing.T) payload {
	t.Helper()
	var out bytes.Buffer
	w := multipart.NewWriter(&out)
	for k, v := range map[string]string{
		"id": p.id, "workId": p.workID, "title": "Концерт", "composer": p.composer,
		"arranger": "Тестовый автор", "level": "2", "cover": "3", "price": "19999", "rights": "true",
	} {
		if err := w.WriteField(k, v); err != nil {
			t.Fatal(err)
		}
	}
	for _, value := range p.tonalities {
		if err := w.WriteField("tonality", value); err != nil {
			t.Fatal(err)
		}
	}
	for name, body := range map[string][]byte{"pdf": p.pdf, "midi": p.midi} {
		if body == nil {
			continue
		}
		f, err := w.CreateFormFile(name, "score."+name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = f.Write(body); err != nil {
			t.Fatal(err)
		}
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	return payload{body: out.Bytes(), contentType: w.FormDataContentType()}
}

func (p publication) upload(t *testing.T, seller client, want string) contracts.Score {
	t.Helper()
	v := request[contracts.Score](t, seller, "/api/scores", p.form(t))
	if v.ID == "" || v.WorkID == "" || (p.id != "" && v.ID != p.id) || (p.workID != "" && v.WorkID != p.workID) {
		t.Fatalf("incorrect edition or work on upload: %+v", v)
	}
	deadline := time.Now().Add(25 * time.Second)
	for v.State == "processing" && time.Now().Before(deadline) {
		time.Sleep(100 * time.Millisecond)
		v = request[contracts.Score](t, seller, "/api/scores/"+v.ID, nil)
	}
	if v.State != want {
		t.Fatalf("worker returned %s, expected %s (%s)", v.State, want, v.Reason)
	}
	return v
}

func (c client) transition(t *testing.T, id, action, reason, want string) contracts.Score {
	t.Helper()
	v := request[contracts.Score](t, c, "/api/scores/"+id+"/"+action, fields{"reason": reason})
	if v.State != want || v.ID != id || v.Reason != reason || len(v.History) == 0 {
		t.Fatalf("wrong result of %s: %+v", action, v)
	}
	return v
}

func webhook(t *testing.T, order contracts.Order, status string) payload {
	t.Helper()
	b, err := json.Marshal(fields{"eventId": order.ID + "-" + status, "orderId": order.ID,
		"amount": order.Amount, "currency": order.Currency, "status": status})
	if err != nil {
		t.Fatal(err)
	}
	return payload{b, "application/json", signature(b)}
}
