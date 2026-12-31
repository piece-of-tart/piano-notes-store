package market

import (
	"context"
	"database/sql"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

const adminPageSize = 20

func adminPage(r *http.Request) (string, int, error) {
	params, err := url.ParseQuery(r.URL.RawQuery)
	q := strings.TrimSpace(params.Get("q"))
	if err != nil || len(params["q"]) > 1 || !utf8.ValidString(q) || utf8.RuneCountInString(q) > 200 || strings.ContainsRune(q, 0) {
		return "", 0, invalid("Проверьте параметры поиска")
	}
	if !params.Has("page") {
		return q, 1, nil
	}
	page, err := strconv.Atoi(params.Get("page"))
	if err != nil || len(params["page"]) != 1 || page < 1 || page > 1_000_000 {
		return "", 0, invalid("Некорректный номер страницы")
	}
	return q, page, nil
}

// Reports and order filters share half-open periods, including the first
// instant and excluding the last. Keep the UTC calendar bounded.
func adminPeriod(r *http.Request) (time.Time, time.Time, error) {
	params, err := url.ParseQuery(r.URL.RawQuery)
	from, startErr := time.Parse(time.RFC3339, params.Get("from"))
	until, endErr := time.Parse(time.RFC3339, params.Get("until"))
	from, until = from.UTC(), until.UTC()
	if err != nil || len(params["from"]) != 1 || len(params["until"]) != 1 ||
		startErr != nil || endErr != nil || from.Year() < 1970 || until.Year() > 9999 ||
		from.Nanosecond()%1000 != 0 || until.Nanosecond()%1000 != 0 ||
		!from.Before(until) || until.Sub(from) > 366*24*time.Hour {
		return time.Time{}, time.Time{}, invalid("Укажите период до 366 дней с датами в формате RFC 3339")
	}
	return from, until, nil
}

type adminList[T any] struct {
	Items []T `json:"items"`
	Page  int `json:"page"`
	Total int `json:"total"`
}

// Count and page share a snapshot, even for an empty page or a concurrent
// payment. The last two placeholders in listSQL are LIMIT and OFFSET.
func readAdminPage[T any](ctx context.Context, db *sql.DB, page int, countSQL, listSQL string, scan func(scanner) (T, error), args ...any) (adminList[T], error) {
	result := adminList[T]{Items: []T{}, Page: page}
	tx, err := db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
	if err != nil {
		return result, err
	}
	defer tx.Rollback()
	if err := tx.QueryRowContext(ctx, countSQL, args...).Scan(&result.Total); err != nil {
		return result, err
	}
	rows, err := tx.QueryContext(ctx, listSQL, append(args, adminPageSize, (page-1)*adminPageSize)...)
	if err != nil {
		return result, err
	}
	defer rows.Close()
	for rows.Next() {
		item, err := scan(rows)
		if err != nil {
			return result, err
		}
		result.Items = append(result.Items, item)
	}
	if err := rows.Err(); err != nil {
		return result, err
	}
	return result, tx.Commit()
}
