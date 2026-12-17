//go:build !integration

package checkout

import (
	"errors"
	"strings"
	"testing"
)

func TestRequest(t *testing.T) {
	t.Parallel()
	id, key := strings.Repeat("я", 80), strings.Repeat("к", 64)
	for _, tc := range []struct {
		name    string
		request Request
		want    error
	}{
		{"byte limits", Request{id, key}, nil},
		{"empty score", Request{"", key}, ErrRequest},
		{"long score", Request{id + "1", key}, ErrRequest},
		{"NUL in score", Request{"s\x00", key}, ErrRequest},
		{"empty key", Request{id, ""}, ErrRequest},
		{"blank key", Request{id, "\t \u00a0"}, ErrRequest},
		{"long key", Request{id, key + "1"}, ErrRequest},
		{"NUL in key", Request{id, "x\x00"}, ErrRequest},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if err := tc.request.Validate(); !errors.Is(err, tc.want) {
				t.Fatalf("Validate() = %v, want %v", err, tc.want)
			}
		})
	}
}

func TestKeyBoundToExactEdition(t *testing.T) {
	t.Parallel()
	r := Request{ScoreID: "edition-1", Key: "first"}
	if err := r.CheckRetry("edition-1"); err != nil {
		t.Fatal(err)
	}
	if err := r.CheckRetry("edition-2"); !errors.Is(err, ErrKeyConflict) {
		t.Fatalf("same key with a different edition: %v", err)
	}
}

func TestCheckEdition(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct {
		seller string
		price  int
		want   error
	}{
		{"seller", 50, nil},
		{"seller", 0, ErrFreeEdition},
		{"buyer", 50, ErrOwnEdition},
		{"buyer", 0, ErrOwnEdition},
	} {
		if err := CheckEdition("buyer", tc.seller, tc.price); !errors.Is(err, tc.want) {
			t.Errorf("seller=%q price=%d: got %v, want %v", tc.seller, tc.price, err, tc.want)
		}
	}
}

func TestNewOrdersAllowed(t *testing.T) {
	t.Parallel()
	for _, tc := range []struct{ paused, providerEnabled, want bool }{
		{false, true, true},
		{false, false, false},
		{true, true, false},
		{true, false, false},
	} {
		if got := NewOrdersAllowed(tc.paused, tc.providerEnabled); got != tc.want {
			t.Errorf("paused=%v providerEnabled=%v: got %v", tc.paused, tc.providerEnabled, got)
		}
	}
}

func TestNotification(t *testing.T) {
	t.Parallel()
	id := strings.Repeat("x", 160)
	for _, tc := range []struct {
		eventID, orderID, status string
		want                     error
	}{
		{id, id, "paid", nil},
		{id, id, "cancelled", nil},
		{id, id, "failed", nil},
		{"", id, "unknown", ErrNotification},
		{id, "", "paid", ErrNotification},
		{id + "1", id, "paid", ErrNotification},
		{id, id + "1", "paid", ErrNotification},
		{"\x00", id, "paid", ErrNotification},
		{id, "\x00", "paid", ErrNotification},
		{id, id, "pending", ErrStatus},
		{id, id, "PAID", ErrStatus},
	} {
		err := ValidateNotification(tc.eventID, tc.orderID, tc.status)
		if !errors.Is(err, tc.want) {
			t.Errorf("ValidateNotification(%q, %q, %q) = %v, want %v", tc.eventID, tc.orderID, tc.status, err, tc.want)
		}
	}
}

func TestPaymentTransitions(t *testing.T) {
	t.Parallel()
	for _, current := range []string{"pending", "paid", "cancelled", "failed"} {
		order := Order{Amount: 3900, Currency: "RUB", Status: current}
		for status, first := range map[string]Transition{
			"paid":      {Status: "paid", GrantPurchase: true},
			"failed":    {Status: "failed"},
			"cancelled": {Status: "cancelled"},
		} {
			var want Transition
			if current == "pending" {
				want = first
			}
			if got, err := order.ApplyPayment(3900, "RUB", status); err != nil || got != want {
				t.Errorf("%s + %s: got %+v, %v, want %+v", current, status, got, err, want)
			}
		}
	}
}

func TestRejectInvalidPaymentEvenOnRetry(t *testing.T) {
	t.Parallel()
	for _, current := range []string{"pending", "paid"} {
		order := Order{Amount: 3900, Currency: "RUB", Status: current}
		for _, tc := range []struct {
			amount           int
			currency, status string
			want             error
		}{
			{3899, "RUB", "paid", ErrCharge},
			{3900, "USD", "paid", ErrCharge},
			{3900, "RUB", "unknown", ErrStatus},
		} {
			got, err := order.ApplyPayment(tc.amount, tc.currency, tc.status)
			if !errors.Is(err, tc.want) || got != (Transition{}) {
				t.Errorf("%s + %+v: got %+v, %v", current, tc, got, err)
			}
		}
	}
}
