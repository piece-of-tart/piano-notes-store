// Package httpguard centralizes browser request checks shared across API modules.
package httpguard

import (
	"net/http"
	"net/url"
	"strings"
)

func SameOrigin(r *http.Request) bool {
	site := r.Header.Get("Sec-Fetch-Site")
	if site != "" && site != "same-origin" && site != "none" {
		return false
	}
	raw := r.Header.Get("Origin")
	if raw == "" {
		return true
	}
	origin, err := url.Parse(raw)
	if err != nil || origin.User != nil || origin.Path != "" || origin.RawQuery != "" || origin.Fragment != "" || !strings.EqualFold(origin.Host, r.Host) {
		return false
	}
	// TLS may terminate at a reverse proxy. Modern browsers also attest to
	// the scheme, host and port in Sec-Fetch-Site.
	return (origin.Scheme == "https" && (r.TLS != nil || site == "same-origin")) || (origin.Scheme == "http" && r.TLS == nil)
}
