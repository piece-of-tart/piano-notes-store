package market

import (
	"context"
	"database/sql"
	_ "embed"
	"encoding/json"
	"net/url"
	"regexp"
)

//go:embed composers.json
var composerFile []byte

// The editorial index can credit one edition to several composers. Names
// in user uploads and search aliases do not confer an editorial credit.
var composerEditions = func() map[string][]string {
	var list []struct {
		Key      string
		Editions []int
	}
	if err := json.Unmarshal(composerFile, &list); err != nil {
		panic(err)
	}
	byKey := make(map[string][]string, len(list))
	for _, c := range list {
		if c.Key == "" || len(c.Editions) == 0 || byKey[c.Key] != nil {
			panic("invalid or duplicate composer key: " + c.Key)
		}
		for _, n := range c.Editions {
			byKey[c.Key] = append(byKey[c.Key], DemoScoreID(n))
		}
	}
	return byKey
}()

var catalogDecimal = regexp.MustCompile(`^[0-9]+$`)

func catalogMaximum(params url.Values, key string, upper int) (int, error) {
	if !params.Has(key) {
		return 0, nil
	}
	if len(params[key]) != 1 || !catalogDecimal.MatchString(params.Get(key)) {
		return 0, invalid("Некорректное значение " + key)
	}
	return number(params, key, 0, 1, upper)
}

func catalogFlag(params url.Values, key string) (bool, error) {
	if !params.Has(key) {
		return false, nil
	}
	v := params.Get(key)
	if len(params[key]) != 1 || (v != "true" && v != "false") {
		return false, invalid("Некорректное значение " + key)
	}
	return v == "true", nil
}

func (s *Server) catalogSnapshot(ctx context.Context) (*sql.Tx, error) {
	return s.db.BeginTx(ctx, &sql.TxOptions{Isolation: sql.LevelRepeatableRead, ReadOnly: true})
}

type catalogCounts struct {
	total              int
	genres, tonalities json.RawMessage
}

// Each facet ignores only its own selection. Match both predicates on a
// single edition before counting families. Explicit ids count editions.
// $1 and $2 replace the viewer arguments, $17 is the last optional flag.
func catalogTotals(ctx context.Context, tx *sql.Tx, filter string, args []any, withGenre string, facets, tonalityFacets bool) (catalogCounts, error) {
	query := `WITH eligible AS (
		SELECT CASE WHEN cardinality($6::text[]) = 0 THEN COALESCE(w.arrangement_of,w.id) ELSE s.id END AS piece,
			s.genres, s.tonality, ($2::text='' OR $2=ANY(s.genres)) AS matches_genre,
			` + matchesTonality + ` AS matches_tonality
		FROM scores s JOIN works w ON w.id=s.work_id` + filter + `
	)
	SELECT (SELECT count(DISTINCT piece) FROM eligible WHERE matches_genre AND matches_tonality),
		CASE WHEN $1::boolean THEN (
			SELECT COALESCE(json_object_agg(tag,n),'{}'::json) FROM (
				SELECT tag, count(DISTINCT piece) AS n
				FROM eligible CROSS JOIN unnest(genres) AS tags(tag)
				WHERE matches_tonality
				GROUP BY tag
			) counts
		) END,
		CASE WHEN $17::boolean THEN (
			SELECT COALESCE(json_object_agg(label,n),'{}'::json) FROM (
				SELECT label, count(DISTINCT piece) AS n
				FROM eligible CROSS JOIN LATERAL (VALUES
					(tonality), (CASE WHEN right(tonality,1)='m' THEN 'minor' ELSE 'major' END)
				) AS keys(label)
				WHERE matches_genre AND tonality<>''
				GROUP BY label
			) counts
		) END`
	var total int
	var genres, tonalities []byte
	params := append([]any{facets, withGenre}, args...)
	err := tx.QueryRowContext(ctx, query, append(params, tonalityFacets)...).Scan(&total, &genres, &tonalities)
	return catalogCounts{total, genres, tonalities}, err
}
