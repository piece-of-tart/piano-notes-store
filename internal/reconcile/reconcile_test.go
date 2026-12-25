//go:build !integration

package reconcile

import (
	"context"
	"encoding/json"
	"errors"
	"reflect"
	"strings"
	"testing"
)

func TestCompareCSV(t *testing.T) {
	t.Parallel()
	orders := map[string]purchase{a: {10201, "RUB"}, b: {500, "EUR"}, c: {50, "ABC"}, d: {10, "USD"}}
	r := Report{From: begin, Until: end, Orders: len(orders)}
	input := header +
		a + ",10201,RUB\n" +
		b + ",500,EUR\n" +
		strings.ToUpper(b) + ",500,EUR\n" +
		c + ",15,private@example.org\n" +
		external + ",20,RUB\n" +
		external + ",20,RUB\n"
	if err := compareCSV(t.Context(), &r, orders, strings.NewReader(input)); err != nil {
		t.Fatal(err)
	}
	want := []Issue{
		{Kind: "duplicate", Row: 4, OrderID: b},
		{Kind: "amount_mismatch", Row: 5, OrderID: c},
		{Kind: "currency_mismatch", Row: 5, OrderID: c},
		{Kind: "missing_in_db", Row: 6},
		{Kind: "duplicate", Row: 7},
		{Kind: "missing_in_csv", OrderID: d},
	}
	if r.OK() || r.Rows != 6 || r.Matched != 1 || !reflect.DeepEqual(r.Issues, want) {
		t.Fatalf("unexpected report: %+v", r)
	}
	data, err := json.Marshal(r)
	if err != nil || strings.Contains(string(data), "private") || strings.Contains(string(data), external) {
		t.Fatal("untrusted CSV value in output")
	}
}

func TestValidAndEmptyCSV(t *testing.T) {
	t.Parallel()
	r := Report{From: begin, Until: end}
	if err := compareCSV(t.Context(), &r, nil, strings.NewReader(header)); err != nil || !r.OK() {
		t.Fatalf("empty period: %+v %v", r, err)
	}
	orders := map[string]purchase{a: {10201, "RUB"}}
	input := header + a + "," + "\"10201\",RUB\r\n"
	r.Orders = len(orders)
	if err := compareCSV(t.Context(), &r, orders, strings.NewReader(input)); err != nil || !r.OK() {
		t.Fatalf("valid match: %+v %v", r, err)
	}
}

func TestInvalidInput(t *testing.T) {
	t.Parallel()
	for _, csv := range []string{"", "private", header + "private,1,RUB", header + a + ",private,RUB",
		header + a + ",9.99,RUB", header + a + ",1,", header + a + ",9223372036854775808,RUB",
		header + a + ",1,RUB,private", header + a + ",1,\"private", header + a + ",1,\xff"} {
		err := compareCSV(t.Context(), new(Report), nil, strings.NewReader(csv))
		if err == nil || strings.Contains(err.Error(), "private") {
			t.Fatal("missing or unsafe error")
		}
	}
	if r, err := Compare(t.Context(), nil, end, begin, nil); err == nil || r.OK() {
		t.Fatal("accepted reversed period")
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if err := compareCSV(ctx, new(Report), nil, strings.NewReader(header)); !errors.Is(err, context.Canceled) {
		t.Fatal("cancellation ignored")
	}
}
