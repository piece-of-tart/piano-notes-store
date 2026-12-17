// Package reconcile compares gross paid order amounts to an independent CSV.
// The caller supplies only the rows for the specified purchase interval.
// This package never updates orders or grants access.
package reconcile

import (
	"context"
	"database/sql"
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"
)

type Report struct {
	From    time.Time `json:"from"`
	Until   time.Time `json:"until"`
	Orders  int       `json:"orders"`
	Rows    int       `json:"rows"`
	Matched int       `json:"matched"`
	Issues  []Issue   `json:"issues"`
}

// Row is the CSV record number, with the header at 1. OrderID appears
// only for an order present in the database. No CSV data is echoed.
type Issue struct {
	Kind    string `json:"kind"`
	Row     int    `json:"row,omitempty"`
	OrderID string `json:"orderId,omitempty"`
}

func (r Report) OK() bool {
	return r.From.Before(r.Until) && len(r.Issues) == 0 && r.Matched == r.Orders && r.Matched == r.Rows
}

type purchase struct {
	amount   int64
	currency string
}

var uuid = regexp.MustCompile(`^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$`)

const ordersSQL = `
SELECT o.id, o.amount, o.currency
FROM purchases p JOIN orders o ON o.id = p.order_id
WHERE p.purchased_at >= $1 AND p.purchased_at < $2 AND o.status = 'paid'`

// Compare reads a single consistent SELECT and a UTF-8 CSV without BOM,
// with header order_id,amount,currency. Amounts are gross integer minor units,
// compared per order without conversion, rounding or fee calculations.
func Compare(ctx context.Context, db *sql.DB, from, until time.Time, input io.Reader) (Report, error) {
	if !from.Before(until) {
		return Report{}, errors.New("начало интервала должно предшествовать концу")
	}
	if db == nil || input == nil {
		return Report{}, errors.New("для сверки нужны база данных и реестр CSV")
	}
	report := Report{From: from.UTC(), Until: until.UTC(), Issues: []Issue{}}
	orders, err := load(ctx, db, report.From, report.Until)
	if err != nil {
		if ctx.Err() != nil {
			return Report{}, ctx.Err()
		}
		return Report{}, errors.New("не удалось прочитать оплаченные заказы")
	}
	report.Orders = len(orders)
	if err := report.compareCSV(ctx, orders, input); err != nil {
		return Report{}, err
	}
	return report, nil
}

func load(ctx context.Context, db *sql.DB, from, until time.Time) (map[string]purchase, error) {
	rows, err := db.QueryContext(ctx, ordersSQL, from, until)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	orders := make(map[string]purchase)
	for rows.Next() {
		var id string
		var item purchase
		if err := rows.Scan(&id, &item.amount, &item.currency); err != nil {
			return nil, err
		}
		if !uuid.MatchString(id) {
			return nil, errors.New("неверный идентификатор заказа")
		}
		orders[strings.ToLower(id)] = item
	}
	return orders, rows.Err()
}

func (r *Report) compareCSV(ctx context.Context, orders map[string]purchase, input io.Reader) error {
	reader := csv.NewReader(input)
	reader.FieldsPerRecord = 3
	header, err := reader.Read()
	if err != nil || header[0] != "order_id" || header[1] != "amount" || header[2] != "currency" {
		return errors.New("ожидается заголовок CSV order_id,amount,currency")
	}
	// A duplicated order cannot count toward the one-to-one matches, even
	// if its first record agreed with the database.
	seen := make(map[string]bool)
	for {
		if err := ctx.Err(); err != nil {
			return err
		}
		fields, err := reader.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		r.Rows++
		row := r.Rows + 1
		if err != nil {
			return fmt.Errorf("запись CSV %d: ошибка чтения или формата", row)
		}
		if !uuid.MatchString(fields[0]) {
			return fmt.Errorf("запись CSV %d: ожидается UUID заказа", row)
		}
		id := strings.ToLower(fields[0])
		amount, err := strconv.ParseInt(fields[1], 10, 64)
		if err != nil {
			return fmt.Errorf("запись CSV %d: сумма должна быть целым числом", row)
		}
		currency := fields[2]
		if currency == "" || !utf8.ValidString(currency) || strings.ContainsFunc(currency, unicode.IsControl) {
			return fmt.Errorf("запись CSV %d: проверьте поле currency", row)
		}
		item, known := orders[id]
		add := func(kind string) {
			issue := Issue{Kind: kind, Row: row}
			if known {
				issue.OrderID = id
			}
			r.Issues = append(r.Issues, issue)
		}
		_, dup := seen[id]
		if dup {
			add("duplicate")
		}
		if !known {
			if !dup {
				add("missing_in_db")
			}
		} else {
			if item.amount != amount {
				add("amount_mismatch")
			}
			if item.currency != currency {
				add("currency_mismatch")
			}
		}
		seen[id] = !dup && known && item.amount == amount && item.currency == currency
	}
	var absent []string
	for id := range orders {
		if matched, ok := seen[id]; !ok {
			absent = append(absent, id)
		} else if matched {
			r.Matched++
		}
	}
	sort.Strings(absent)
	for _, id := range absent {
		r.Issues = append(r.Issues, Issue{Kind: "missing_in_csv", OrderID: id})
	}
	return nil
}
