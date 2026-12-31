//go:build !integration

package editorial

import (
	"encoding/json"
	"os"
	"testing"
)

func TestBootstrapDocuments(t *testing.T) {
	t.Parallel()
	data, err := os.ReadFile("../../seed/editorial.json")
	if err != nil {
		t.Fatal(err)
	}
	var entries []Entry
	if err := json.Unmarshal(data, &entries); err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		if _, err := e.validate(); err != nil {
			t.Errorf("%s/%s: %v", e.Kind, e.Slug, err)
		}
	}
}
func TestInvalidDocuments(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct{ kind, body string }{
		{"composer", `{"intro":"abc","editions":[1,2],"pick":3}`},
		{"composer", `{"intro":"abc","editions":[1],"pick":1,"journal":"javascript:alert()"}`},
		{"cycle", `{"caption":"abc","description":"text","editions":[2,2]}`},
		{"collection", `{"caption":"abc","description":"text","editions":["bad"]}`},
		{"article", `{"category":"Кино","lead":"a","listening":"abc","linkLabel":"Практика","numbers":[1],"alt":"x","sections":[{"heading":"a","text":["b"],"source":{"name":"x","url":"javascript:alert(1)"}}]}`},
	} {
		e := Entry{Kind: tc.kind, Slug: "test", Title: "Test", AssetID: 1, Body: json.RawMessage(tc.body)}
		if _, err := e.validate(); err == nil {
			t.Errorf("accepted %s", tc.body)
		}
	}
}

func TestRejectAmbiguousKeys(t *testing.T) {
	t.Parallel()
	for _, body := range []string{
		`{"intro":"abc","Editions":[1],"pick":1}`,
		`{"intro":"abc","editions":[1],"pick":2,"pick":1}`,
		`{"intro":"abc","editions":[1],"pick":1,"journal":null}`,
	} {
		e := Entry{Kind: "composer", Slug: "test", Title: "Test", AssetID: 1, Body: json.RawMessage(body)}
		if _, err := e.validate(); err == nil {
			t.Errorf("accepted %s", body)
		}
	}
}

func TestBannerSlots(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		slug, body string
		valid      bool
	}{
		{"gallery", "{}", true}, {"landscape", "{}", true}, {"practice", "{}", true},
		{"unknown", "{}", false}, {"practice", `{"title":"extra"}`, false},
	} {
		e := Entry{Kind: "banner", Slug: tc.slug, Title: "Banner", AssetID: 22, Body: json.RawMessage(tc.body)}
		if _, err := e.validate(); (err == nil) != tc.valid {
			t.Errorf("%s %s: %v", tc.slug, tc.body, err)
		}
	}
}
