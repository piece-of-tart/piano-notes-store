//go:build !integration

package market

import (
	"net/http/httptest"
	"testing"

	"piano/contracts"
)

func TestMatchesAccount(t *testing.T) {
	t.Parallel()
	buyer := &contracts.User{ID: "buyer"}
	for _, test := range []struct {
		account string
		user    *contracts.User
		want    bool
	}{
		{"", nil, true},
		{"", buyer, true},
		{"guest", nil, true},
		{"guest", buyer, false},
		{"buyer", nil, false},
		{"buyer", buyer, true},
		{"stranger", buyer, false},
	} {
		r := httptest.NewRequest("GET", "/api/scores", nil)
		if test.account != "" {
			r.Header.Set("X-Piano-Account", test.account)
		}
		if matchesAccount(r, test.user) != test.want {
			t.Errorf("header %q, session %+v: want %t", test.account, test.user, test.want)
		}
	}
}
