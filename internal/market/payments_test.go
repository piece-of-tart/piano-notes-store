//go:build !integration

package market

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestInvalidOrderRequest(t *testing.T) {
	t.Parallel()
	r := httptest.NewRequest(http.MethodPost, "/api/orders", strings.NewReader(`{"scoreId":"one","key":" "}`))
	_, err := new(Server).createOrder(httptest.NewRecorder(), r, nil)
	if want := (failure{http.StatusBadRequest, "Укажите версию и ключ заказа"}); err != want {
		t.Fatalf("got %#v, want %#v", err, want)
	}
}

func TestRejectedWebhook(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		name, body string
		signed     bool
		code       int
		message    string
	}{
		{"signature before JSON", "{", false, http.StatusUnauthorized, "Подпись уведомления не совпадает"},
		{"invalid JSON", "{", true, http.StatusBadRequest, "Некорректное уведомление"},
		{"missing IDs", "{}", true, http.StatusBadRequest, "Некорректное уведомление"},
		{"invalid status", `{"eventId":"e","orderId":"o","status":"pending"}`, true, http.StatusBadRequest, "Неизвестный статус платежа"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			s := New(nil, nil, "local test")
			r := httptest.NewRequest(http.MethodPost, "/api/payments/webhook", strings.NewReader(tc.body))
			if tc.signed {
				r.Header.Set("X-Signature", s.provider.sign([]byte(tc.body)))
			}
			w := httptest.NewRecorder()
			s.webhook(w, r)
			if w.Code != tc.code || strings.TrimSpace(w.Body.String()) != `{"error":"`+tc.message+`"}` {
				t.Fatalf("got %d %s, want %d %q", w.Code, w.Body, tc.code, tc.message)
			}
			if got := s.paymentErrors.Load(); got != 1 {
				t.Fatalf("payment errors = %d, want 1", got)
			}
		})
	}
}
