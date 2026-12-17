// Package editorial owns the publishable content of the storefront.
package editorial

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"
)

var (
	ErrInvalid  = errors.New("проверьте поля публикации")
	ErrConflict = errors.New("публикация изменена или адрес уже занят")
	ErrAsset    = errors.New("выберите готовое изображение")
	ErrEdition  = errors.New("выберите опубликованные издания")
	slug        = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)
	uuid        = regexp.MustCompile(`^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`)
)

type Entry struct {
	AssetKind string          `json:"assetKind,omitempty"`
	Kind      string          `json:"kind"`
	Slug      string          `json:"slug"`
	Title     string          `json:"title"`
	AssetID   int             `json:"assetId"`
	Position  int             `json:"position"`
	Revision  int             `json:"revision"`
	Archived  bool            `json:"archived"`
	Body      json.RawMessage `json:"body"`
}

// Legacy seed numbers and stable IDs of seller editions use the same lookup.
type edition string

func (e *edition) UnmarshalJSON(data []byte) error {
	if len(data) > 0 && data[0] == '"' {
		var id string
		if json.Unmarshal(data, &id) != nil || !uuid.MatchString(id) {
			return ErrEdition
		}
		*e = edition(id)
		return nil
	}
	n, err := strconv.ParseUint(string(data), 10, 32)
	if err != nil || n == 0 {
		return ErrEdition
	}
	*e = edition(fmt.Sprintf("10000000-0000-4000-8000-%012d", n))
	return nil
}

type collection struct {
	Caption, Description string
	Editions             []edition
	Movements            bool
}
type composer struct {
	Intro, Journal string
	Pick           edition
	Editions       []edition
}
type article struct {
	Category, Lead, LinkLabel, Alt, Listening string
	Numbers                                   []edition
	Collection                                *struct{ Key, Label string }
	Sections                                  []struct {
		Heading    string
		Text       []string
		Edition    *edition
		Listen     bool
		Source     *struct{ Name, URL string }
		Comparison *struct {
			Edition  int
			Question string
			Clips    []struct {
				Edition     *int
				Bars, Title string
				Start, End  *int
			}
			Pulse *struct {
				BPM, BeatsPerBar int
				Directions       []string
			}
		}
	}
}

func validText(text string, max int) bool {
	return strings.TrimSpace(text) != "" && utf8.RuneCountInString(text) <= max && !strings.ContainsRune(text, 0)
}

func (a *article) valid() bool {
	if !slices.Contains([]string{"Практика", "На слух", "В подборке"}, a.LinkLabel) ||
		!slices.Contains([]string{"Практика", "События", "Кино"}, a.Category) ||
		!validText(a.Lead, 2000) || !validText(a.Listening, 2000) || !validText(a.Alt, 500) || len(a.Sections) == 0 {
		return false
	}
	if c := a.Collection; c != nil && (!slug.MatchString(c.Key) || !validText(c.Label, 200)) {
		return false
	}
	for _, s := range a.Sections {
		if s.Edition != nil && !slices.Contains(a.Numbers, *s.Edition) {
			return false
		}
		if !validText(s.Heading, 300) || len(s.Text) == 0 {
			return false
		}
		for _, p := range s.Text {
			if !validText(p, 8000) {
				return false
			}
		}
		if s.Source != nil {
			u, err := url.Parse(s.Source.URL)
			if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || !validText(s.Source.Name, 300) {
				return false
			}
		}
		if c := s.Comparison; c != nil {
			if len(c.Clips) == 0 || len(c.Clips) > 10 || c.Edition <= 0 || !validText(c.Question, 2000) {
				return false
			}
			for _, clip := range c.Clips {
				if clip.Edition != nil && *clip.Edition <= 0 || !validText(clip.Bars, 100) || !validText(clip.Title, 300) ||
					clip.Start == nil || clip.End == nil || *clip.Start < 0 || *clip.End <= *clip.Start || *clip.End > 900000 {
					return false
				}
			}
			if p := c.Pulse; p != nil && (p.BPM < 20 || p.BPM > 300 || p.BeatsPerBar < 1 || p.BeatsPerBar > 16 || len(p.Directions) == 0 || slices.ContainsFunc(p.Directions, func(text string) bool { return !validText(text, 200) })) {
				return false
			}
		}
	}
	return true
}

func (e Entry) validate() ([]string, error) {
	if !slug.MatchString(e.Slug) || len(e.Slug) > 80 || !validText(e.Title, 200) ||
		e.AssetID <= 0 || e.AssetID > 2147483647 || e.Position < 0 || e.Position > 2147483647 || e.Revision < 0 || e.Revision >= 2147483647 ||
		len(e.Body) > 128<<10 || !json.Valid(e.Body) || !canonicalFields(json.NewDecoder(bytes.NewReader(e.Body)), 0) || bytes.Contains(e.Body, []byte(`\u0000`)) {
		return nil, ErrInvalid
	}
	dec := json.NewDecoder(bytes.NewReader(e.Body))
	dec.DisallowUnknownFields()
	var ids []edition
	switch e.Kind {
	case "banner":
		if !slices.Contains([]string{"gallery", "landscape", "practice"}, e.Slug) ||
			dec.Decode(&struct{}{}) != nil || bytes.Equal(e.Body, []byte("null")) {
			return nil, ErrInvalid
		}
		return nil, nil
	case "article":
		var a article
		if dec.Decode(&a) != nil || !a.valid() {
			return nil, ErrInvalid
		}
		ids = a.Numbers
	case "composer":
		var c composer
		if dec.Decode(&c) != nil || !validText(c.Intro, 2000) || !slices.Contains(c.Editions, c.Pick) ||
			(c.Journal != "" && (!strings.HasPrefix(c.Journal, "/journal/") || !slug.MatchString(strings.TrimPrefix(c.Journal, "/journal/")))) {
			return nil, ErrInvalid
		}
		ids = c.Editions
	case "collection", "cycle":
		var c collection
		if dec.Decode(&c) != nil || !validText(c.Caption, 300) || !validText(c.Description, 3000) {
			return nil, ErrInvalid
		}
		ids = c.Editions
	default:
		return nil, ErrInvalid
	}
	if len(ids) == 0 || len(ids) > 100 {
		return nil, ErrEdition
	}
	result := make([]string, 0, len(ids))
	for _, id := range ids {
		if slices.Contains(result, string(id)) {
			return nil, ErrEdition
		}
		result = append(result, string(id))
	}
	return result, nil
}
