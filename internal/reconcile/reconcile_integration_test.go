//go:build integration

package reconcile

import (
	"database/sql"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	_ "github.com/jackc/pgx/v5/stdlib"
)

// No real orders are used. Only temporary tables are visible on this connection.
func TestComparePostgres(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Fatal("missing sandbox configuration: run make integration")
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
