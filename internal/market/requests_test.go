//go:build !integration

package market

import (
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"

	"piano/contracts"
)

func TestReadPieceRequest(t *testing.T) {
	t.Parallel()
	read := func(body string) (contracts.PieceRequest, error) {
		r := httptest.NewRequest("POST", "/api/requests", strings.NewReader(body))
		return readPieceRequest(httptest.NewRecorder(), r)
	}
	title := strings.Repeat("ё", 120)
	v, err := read(fmt.Sprintf(`{"action":"add","title":%q,"artist":" И.С.Бах  /  AC/DC ","level":3}`, title))
	if err != nil || v.Title != title || v.Artist != "И.С.Бах / AC/DC" || v.Level != 3 {
		t.Fatal(v, err)
	}
	for _, invalid := range []string{
		"", "  \t ", title + "!", "A\x00B", "a\u200bb", "HTTPS://example.org",
		"Сайт www.example.com", "user@example.net", "https:site", "t.me/name", "сайт.рф",
	} {
		if got := requestText(invalid); got != "" {
			t.Errorf("accepted %q", invalid)
		}
	}
	for _, body := range []string{
		`{}`, `null`, `{"action":"remove","id":""}`, `{"action":"remove","id":"a/b"}`,
		`{"action":"remove","id":"item","artist":""}`,
		`{"action":"add","title":"A","artist":"B","level":1,"id":""}`,
		`{"action":"add","title":"A","artist":"B","level":1,"userId":"someone"}`,
		`{"action":"add","title":"A","artist":"B","level":1,"file":"audio"}`,
		`{"action":"add","title":"A","artist":"B","level":1} {}`,
		`{"action":"add","title":"A","level":1}`,
		`{"action":"add","title":" ","artist":"B","level":1}`,
		`{"action":"add","title":"A","artist":"B","level":"2"}`,
		`{"action":"add","title":"A","artist":"B","level":0}`,
		`{"action":"add","title":"A","artist":"B","level":4}`,
		`{"action":"pay","title":"A","artist":"B","level":1}`,
	} {
		if _, err := read(body); err == nil {
			t.Errorf("accepted %s", body)
		}
	}
}
