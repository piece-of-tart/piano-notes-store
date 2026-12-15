//go:build !integration

package httpguard

import (
	"net/http/httptest"
	"testing"
)

func TestSameOrigin(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name, scheme, origin, site string
		allowed                    bool
	}{
		{"non-browser client", "http", "", "", true},
		{"local development", "http", "http://PIANO.test:8080", "", true},
		{"TLS", "https", "https://piano.test:8080", "", true},
		{"TLS ingress", "http", "https://piano.test:8080", "same-origin", true},
		{"wrong port", "https", "https://piano.test", "same-origin", false},
		{"downgrade", "https", "http://piano.test:8080", "same-origin", false},
		{"sibling", "http", "http://sub.piano.test:8080", "same-site", false},
		{"missing origin from a foreign page", "http", "", "cross-site", false},
		{"opaque", "http", "null", "", false},
		{"userinfo", "http", "http://user@piano.test:8080", "", false},
		{"path", "http", "http://piano.test:8080/file", "", false},
		{"invalid scheme", "http", "ftp://piano.test:8080", "", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			r := httptest.NewRequest("POST", tc.scheme+"://piano.test:8080/api/orders", nil)
			r.Header.Set("Origin", tc.origin)
			r.Header.Set("Sec-Fetch-Site", tc.site)
			if SameOrigin(r) != tc.allowed {
				t.Errorf("origin %q site %q: want allowed=%t", tc.origin, tc.site, tc.allowed)
			}
		})
	}
}
