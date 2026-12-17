//go:build !integration

package market

import (
	"net/http"
	"net/http/httptest"
	"piano/internal/httpguard"
	"strings"
	"testing"
)

func TestCredentials(t *testing.T) {
	t.Parallel()
	c := credentials{Email: "  Demo@example.org  ", Password: "keyboard"}
	if err := c.validate(); err != nil || c.Email != "demo@example.org" || c.Name != "demo" {
		t.Fatal(c, err)
	}
	for _, invalid := range []credentials{
		{Email: "no-address", Password: "keyboard"},
		{Email: "A <demo@example.org>", Password: "keyboard"},
		{Email: "demo@example.org", Password: "abc"},
		{Email: "demo@example.org", Password: strings.Repeat("x", 73)},
	} {
		if invalid.validate() == nil {
			t.Errorf("accepted %+v", invalid)
		}
	}
}

func TestSignatureCoversWholeBody(t *testing.T) {
	t.Parallel()
	p := testProvider{key: []byte("example secret")}
	body := []byte(`{"eventId":"1","orderId":"2","amount":3100,"currency":"RUB","status":"paid"}`)
	sig := p.sign(body)
	if _, err := p.verify(body, sig); err != nil {
		t.Fatal(err)
	}
	if _, err := p.verify(append(body, ' '), sig); err == nil {
		t.Fatal("accepted modified body")
	}
	if _, err := (testProvider{}).verify(body, sig); err == nil {
		t.Fatal("accepted empty key")
	}
}

func TestBlockForeignForms(t *testing.T) {
	t.Parallel()
	r := httptest.NewRequest(http.MethodPost, "http://demo.example/api/register", nil)
	r.Header.Set("Origin", "https://elsewhere.example")
	if httpguard.SameOrigin(r) {
		t.Fatal("accepted cross-origin form")
	}
	r.Header.Set("Origin", "http://demo.example")
	if !httpguard.SameOrigin(r) {
		t.Fatal("rejected local form")
	}
}
