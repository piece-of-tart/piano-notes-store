//go:build !integration

package market

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestAdminPeriod(t *testing.T) {
	t.Parallel()
	for _, query := range []string{
		"", "until=2024-02-01T00:00:00Z", "from=2024-01-01T00:00:00Z&until=2024-01-01T00:00:00Z",
		"from=2024-01-01T00:00:00Z&until=2025-01-01T00:00:00.001Z",
		"from=2024-01-01T00:00:00Z&until=2024-01-01T00:00:00.0000001Z",
		"from=2024-01-01T00:00:00Z&from=&until=2024-01-02T00:00:00Z",
	} {
		if _, _, err := adminPeriod(httptest.NewRequest("GET", "/?"+query, nil)); err == nil {
			t.Errorf("accepted %q", query)
		}
	}
	start, end, err := adminPeriod(httptest.NewRequest("GET", "/?from=2024-01-01T03:00:00%2B03:00&until=2025-01-01T00:00:00Z", nil))
	if err != nil || start.Hour() != 0 || end.Sub(start).Hours() != 366*24 {
		t.Fatal(start, end, err)
	}
}

func TestAdminPage(t *testing.T) {
	t.Parallel()
	for _, query := range []string{"page=-1", "page=0", "page=1&page=2", "page=", "page=1000001", "q=%ff", "q=%00", "q=" + strings.Repeat("ё", 201), "q=a&q=b"} {
		if _, _, err := adminPage(httptest.NewRequest("GET", "/?"+query, nil)); err == nil {
			t.Errorf("accepted %q", query)
		}
	}
	q, page, err := adminPage(httptest.NewRequest("GET", "/?q=+Ноты+", nil))
	if err != nil || page != 1 || q != "Ноты" {
		t.Fatal(q, page, err)
	}
}
