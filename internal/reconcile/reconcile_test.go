package reconcile

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
)

const (
	a        = "a0000000-0000-4000-8000-000000000001"
	b        = "b0000000-0000-4000-8000-000000000002"
	c        = "c0000000-0000-4000-8000-000000000003"
	d        = "d0000000-0000-4000-8000-000000000004"
	external = "e0000000-0000-4000-8000-000000000005"
	header   = "order_id,amount,currency\r\n"
)

var begin = time.Date(2026, 1, 1, 3, 0, 0, 0, time.FixedZone("MSK", 3*3600))
var end = begin.Add(24 * time.Hour)

func TestCompareCSV(t *testing.T) {
	orders := map[string]purchase{a: {10201, "RUB"}, b: {500, "EUR"}, c: {50, "ABC"}, d: {10, "USD"}}
	r := Report{From: begin, Until: end, Orders: len(orders)}
	input := header +
		a + ",10201,RUB\n" +
		b + ",500,EUR\n" +
		strings.ToUpper(b) + ",500,EUR\n" +
		c + ",15,private@example.org\n" +
		external + ",20,RUB\n" +
		external + ",20,RUB\n"
	if err := r.compareCSV(t.Context(), orders, strings.NewReader(input)); err != nil {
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
	r := Report{From: begin, Until: end}
	if err := r.compareCSV(t.Context(), nil, strings.NewReader(header)); err != nil || !r.OK() {
		t.Fatalf("empty period: %+v %v", r, err)
	}
	orders := map[string]purchase{a: {10201, "RUB"}}
	input := header + a + "," + "\"10201\",RUB\r\n"
	r.Orders = len(orders)
	if err := r.compareCSV(t.Context(), orders, strings.NewReader(input)); err != nil || !r.OK() {
		t.Fatalf("valid match: %+v %v", r, err)
	}
}

func TestInvalidInput(t *testing.T) {
	for _, csv := range []string{"", "private", header + "private,1,RUB", header + a + ",private,RUB",
		header + a + ",9.99,RUB", header + a + ",1,", header + a + ",9223372036854775808,RUB",
		header + a + ",1,RUB,private", header + a + ",1,\"private", header + a + ",1,\xff"} {
		err := new(Report).compareCSV(t.Context(), nil, strings.NewReader(csv))
		if err == nil || strings.Contains(err.Error(), "private") {
			t.Fatal("missing or unsafe error")
		}
	}
	if r, err := Compare(t.Context(), nil, end, begin, nil); err == nil || r.OK() {
		t.Fatal("accepted reversed period")
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if err := new(Report).compareCSV(ctx, nil, strings.NewReader(header)); !errors.Is(err, context.Canceled) {
		t.Fatal("cancellation ignored")
	}
}

// No real orders are used. Only temporary tables are visible on this connection.
func TestComparePostgres(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set TEST_DATABASE_URL for isolated PostgreSQL test")
	}
	db, err := sql.Open("pgx", dsn)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	ctx := t.Context()
	_, err = db.ExecContext(ctx, `
SET search_path = pg_temp;
CREATE TEMP TABLE orders (id text,amount int,currency text,status text);
CREATE TEMP TABLE purchases (order_id text,purchased_at timestamptz);
INSERT INTO orders VALUES
    ('`+a+`', 12345, 'RUB', 'paid'),
    ('`+b+`', 1, 'RUB', 'paid'),
    ('`+c+`', 12345, 'RUB', 'paid'),
    ('`+d+`', 1, 'RUB', 'pending');
INSERT INTO purchases VALUES
    ('`+a+`','2026-01-01 00:00:00+00'),
    ('`+b+`','2026-01-02 00:00:00+00'),
    ('`+c+`','2025-12-31 23:59:59.999999+00'),
    ('`+d+`','2026-01-01 00:00:00+00');
SET default_transaction_read_only = on;
`)
	if err != nil {
		t.Fatal(err)
	}
	report, err := Compare(ctx, db, begin, end, strings.NewReader(header+a+",12345,RUB"))
	if err != nil || !report.OK() || report.Matched != 1 || report.From.Location() != time.UTC || report.Until.Location() != time.UTC {
		t.Fatalf("interval or UTC handling: %+v, %v", report, err)
	}
	report, err = Compare(ctx, db, begin, end, strings.NewReader(header+b+",1,RUB"))
	if err != nil || report.OK() || !reflect.DeepEqual(report.Issues, []Issue{{Kind: "missing_in_db", Row: 2}, {Kind: "missing_in_csv", OrderID: a}}) {
		t.Fatalf("different orders: %+v, %v", report, err)
	}
}
