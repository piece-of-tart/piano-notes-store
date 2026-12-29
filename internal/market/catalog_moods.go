package market

import (
	"context"
	"database/sql"

	"piano/contracts"
)

var moodPicks = [...]struct {
	tag    string
	number int
}{
	{"calm", 15}, {"lyrical", 19}, {"bright", 22},
	{"energetic", 25}, {"dramatic", 16}, {"horror", 21},
}

// Filter before grouping: the original is preferred only if it matches the
// mood and every active constraint. Explicit IDs keep their own editions.
// Six candidates per mood suffice for six distinct examples. Spare another
// mood's editorial pick when there is an equally accessible alternative.
func catalogMoodExamples(ctx context.Context, tx *sql.Tx, u *contracts.User, filter string, args []any) (map[string]contracts.Score, error) {
	query := `WITH editions AS (
		SELECT DISTINCT ON (m.tag, piece) m.tag, m.preferred, s.id,
			CASE WHEN cardinality($6::text[]) = 0 THEN COALESCE(w.arrangement_of,w.id) ELSE s.id END AS piece,
			CASE WHEN ` + mayReadFull + ` THEN 0 ELSE 2 END + s.excerpt::int AS tier
		` + scoreSource + `
		JOIN unnest($17::text[], $18::text[]) AS m(tag,preferred) ON m.tag=ANY(s.genres)
		` + filter + `
		ORDER BY m.tag, piece, w.arrangement_of IS NOT NULL, s.level, s.id
	), ranked AS (
		SELECT tag, id, tier, min(tier) OVER (PARTITION BY tag) AS best,
			row_number() OVER (PARTITION BY tag ORDER BY tier,
				(id=preferred) DESC, id=ANY($18::text[]), id) AS position
		FROM editions
	)
	SELECT tag, id FROM ranked
	WHERE tier=best AND position<=cardinality($17::text[])
	ORDER BY tag, position`
	tags, preferred := make([]string, len(moodPicks)), make([]string, len(moodPicks))
	for i, pick := range moodPicks {
		tags[i], preferred[i] = pick.tag, DemoScoreID(pick.number)
	}
	viewerID, moderator := viewer(u)
	params := append([]any{viewerID, moderator}, args...)
	rows, err := tx.QueryContext(ctx, query, append(params, tags, preferred)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	options := make(map[string][]string)
	for rows.Next() {
		var tag, id string
		if err := rows.Scan(&tag, &id); err != nil {
			return nil, err
		}
		options[tag] = append(options[tag], id)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	result := make(map[string]contracts.Score)
	if len(options) == 0 {
		return result, nil
	}
	selection := chooseMoods(options)
	ids := make([]string, 0, len(selection))
	for _, id := range selection {
		ids = append(ids, id)
	}
	// Reuse the catalog's viewer-specific access, history and arrangement checks.
	scores, err := queryScores(ctx, tx, u, " WHERE s.state='published' AND s.id=ANY($3::text[])", ids)
	if err != nil {
		return nil, err
	}
	for _, score := range scores {
		for tag, id := range selection {
			if id == score.ID {
				result[tag] = score
			}
		}
	}
	return result, nil
}

// Try unused alternatives first, then move an earlier assignment if the
// next mood has no alternative. Reuse an edition only when necessary.
func chooseMoods(options map[string][]string) map[string]string {
	chosen := make(map[string]string)
	owner := make(map[string]string)
	var assign func(string, map[string]bool) bool
	assign = func(tag string, seen map[string]bool) bool {
		if seen[tag] {
			return false
		}
		seen[tag] = true
		for _, id := range options[tag] {
			if owner[id] == "" {
				chosen[tag], owner[id] = id, tag
				return true
			}
		}
		for _, id := range options[tag] {
			if assign(owner[id], seen) {
				chosen[tag], owner[id] = id, tag
				return true
			}
		}
		return false
	}
	for _, pick := range moodPicks {
		tag := pick.tag
		if len(options[tag]) != 0 && !assign(tag, make(map[string]bool)) {
			chosen[tag] = options[tag][0]
		}
	}
	return chosen
}
