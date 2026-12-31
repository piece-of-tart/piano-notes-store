//go:build !integration

package main

import (
	"strings"
	"testing"
)

func TestPaymentIsolation(t *testing.T) {
	t.Parallel()
	secret := strings.Repeat("x", 32)
	for _, tc := range []struct {
		env, key          string
		valid, simulation bool
	}{
		{"production", secret, true, false}, {"production", "", false, false}, {"prod", secret, false, false},
		{"demo", "", false, false}, {"demo", secret, true, true}, {"test", "", true, true}, {"development", "", true, true},
	} {
		c, err := loadConfig(tc.env, tc.key)
		if (err == nil) != tc.valid || (c.simulationKey != "") != tc.simulation || tc.valid && c.downloadKey == "" {
			t.Errorf("environment %s: invalid activation (error %v)", tc.env, err)
		}
	}
}
