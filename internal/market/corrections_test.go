//go:build !integration

package market

import (
	"fmt"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestReadCorrectionInput(t *testing.T) {
	t.Parallel()
	read := func(body string) (correctionInput, error) {
		r := httptest.NewRequest("POST", "/api/scores/x/corrections", strings.NewReader(body))
		return readCorrectionInput(httptest.NewRecorder(), r)
	}
	for _, kind := range []string{"notation", "legibility", "audio", "mismatch"} {
		v, err := read(fmt.Sprintf(`{"key":%q,"kind":%q,"page":500}`, strings.Repeat("x", 128), kind))
		if err != nil || v.Kind != kind || v.PositionMs != nil || v.Bar != nil || v.Hand != "" {
			t.Fatal(v, err)
		}
	}
	const input = `{"key":"x","kind":"notation","page":1`
	for _, body := range []string{
		`{}`, `null`, input + "} {}", `{"key":"x","kind":"notation"}`,
		`{"key":"x","kind":"invalid","page":1}`, `{"kind":"audio","page":1}`,
		`{"key":"x","kind":"audio","page":0}`, `{"key":"x","kind":"audio","page":501}`,
		`{"key":"x@example.org","kind":"audio","page":1}`,
		fmt.Sprintf(`{"key":%q,"kind":"audio","page":1}`, strings.Repeat("x", 129)),
		input + `,"positionMs":null}`, input + `,"positionMs":-1}`, input + `,"positionMs":900000}`,
		input + `,"positionMs":1.2}`, input + `,"bar":"1"}`, input + `,"bar":0}`, input + `,"bar":10000}`,
		input + `,"hand":""}`, input + `,"hand":"both"}`, input + `,"text":"contact me"}`,
		input + `,"userId":"reader"}`, input + `,"scoreId":"other"}`, input + `,"file":"audio"}`,
	} {
		if _, err := read(body); err == nil {
			t.Errorf("accepted %s", body)
		}
	}
}
