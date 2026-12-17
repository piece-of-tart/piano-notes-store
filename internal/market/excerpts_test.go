//go:build !integration

package market

import (
	"net/http"
	"net/url"
	"testing"
)

func TestExcerptField(t *testing.T) {
	t.Parallel()
	form := url.Values{
		"title": {"Study"}, "composer": {"Tutor"}, "level": {"1"},
		"price": {"100"}, "rights": {"true"},
	}
	for _, value := range []string{"true", "false"} {
		form.Set("excerpt", value)
		got, err := scoreFields(&http.Request{PostForm: form})
		if err != nil || got.Excerpt != (value == "true") {
			t.Errorf("excerpt=%s: got %t (%v)", value, got.Excerpt, err)
		}
	}
	for _, values := range [][]string{{""}, {"1"}, {"yes"}, {"True"}, {"true", "false"}, {"true", "true"}} {
		form["excerpt"] = values
		if _, err := scoreFields(&http.Request{PostForm: form}); err == nil {
			t.Errorf("accepted excerpt=%q", values)
		}
	}
}
