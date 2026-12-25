//go:build !integration

package market

import (
	"errors"
	"net/http/httptest"
	"strings"
	"testing"

	"piano/contracts"
)

func TestAdminUserUpdateRequiresCompleteState(t *testing.T) {
	t.Parallel()
	for _, body := range []string{
		`{"disabled":true,"previousRole":"buyer","previousDisabled":false}`,
		`{"role":"admin","previousRole":"buyer","previousDisabled":false}`,
		`{"role":"admin","disabled":false,"previousDisabled":false}`,
		`{"role":"admin","disabled":false,"previousRole":"buyer"}`,
		`{"role":"admin","disabled":null,"previousRole":"buyer","previousDisabled":false}`,
		`{"role":"root","disabled":false,"previousRole":"buyer","previousDisabled":false}`,
		`{"role":"seller","disabled":false,"previousRole":"root","previousDisabled":false}`,
		`{"role":"admin","disabled":false,"previousRole":"buyer","previousDisabled":false,"seeded":false}`,
	} {
		r := httptest.NewRequest("POST", "/", strings.NewReader(body))
		r.SetPathValue("id", "target")
		_, err := (&Server{}).adminUpdateUser(httptest.NewRecorder(), r, &contracts.User{ID: "operator", Role: "admin"})
		var f failure
		if !errors.As(err, &f) || f.code != 400 {
			t.Fatalf("expected invalid body: %s (%v)", body, err)
		}
	}
}

func TestAccountAuditContainsOnlyChangedAccess(t *testing.T) {
	t.Parallel()
	before := adminUser{User: contracts.User{Role: "buyer", Name: "Private name", Email: "private@example.org"}}
	after := before
	after.Role, after.Disabled = "seller", true
	if got := accountDetail(before, after); got != "Роль «Покупатель» изменена на «Продавец». Вход заблокирован." {
		t.Errorf("unexpected audit detail: %q", got)
	}
	before = after
	after.Disabled = false
	if got := accountDetail(before, after); got != "Вход разрешён." {
		t.Errorf("unexpected audit detail: %q", got)
	}
}
