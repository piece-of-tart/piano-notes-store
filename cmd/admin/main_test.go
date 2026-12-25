//go:build !integration

package main

import (
	"io"
	"strings"
	"testing"
)

func TestGrantUsageAndValidation(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name string
		args []string
		want string
	}{
		{"missing email", []string{"grant", "admin"}, "buyer|seller|moderator|admin"},
		{"extra argument", []string{"grant", "user@example.org", "admin", "force"}, "grant <email>"},
		{"unknown role", []string{"grant", "user@example.org", "root"}, "Неизвестная роль"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			err := operate(t.Context(), nil, tc.args, nil, io.Discard)
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("invalid grant: %v", err)
			}
		})
	}
}
