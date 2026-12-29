package market

import (
	"encoding/json"
	"net/http"

	"piano/contracts"
)

// Only fixed column names enter here. Unlike catalog search, literal matches
// preserve accents, punctuation, opus numbers and the entire composer credit.
// PostgreSQL 17's pg_c_utf8 gives Unicode case conversion even on a C locale.
func requestMatchKey(column string) string {
	return `lower(btrim(regexp_replace(normalize(` + column + `, NFC) COLLATE "pg_c_utf8",
		U&'[\0009-\000D\0020\0085\00A0\1680\2000-\200A\2028\2029\202F\205F\3000]+', ' ', 'g')))`
}

// A single snapshot includes requests with no candidate. Compare published
// editions BEFORE grouping works or limiting output. Prefer exact candidates
// as a group, never break a tie by silently picking an edition or a price.
var requestMatchesSQL = `
	WITH mine AS (
		SELECT id, title, artist, level, requested_order,
			` + requestMatchKey("title") + ` AS wanted_title,
			` + requestMatchKey("artist") + ` AS wanted_artist
		FROM piece_requests WHERE user_id=$1
	), candidates AS (
		SELECT m.id AS request_id, s.id, s.title, s.composer, s.arranger, s.level, s.excerpt, s.pages, s.price,
			` + requestMatchKey("s.composer") + ` = m.wanted_artist AND m.wanted_artist NOT IN
			('', 'неизвестный автор', 'автор неизвестен', 'неизвестен', 'неизвестный', 'автор не указан',
			 'аноним', 'неизвестный исполнитель', 'unknown', 'unknown artist', 'unknown composer', 'anonymous',
			 'n/a', '?', '-', '—')
			AS same_artist, s.level=m.level AS same_level
		FROM mine m JOIN scores s ON ` + requestMatchKey("s.title") + ` = m.wanted_title
		WHERE s.state='published'
	), ranked AS (
		SELECT *, same_artist AND same_level AS exact,
			rank() OVER (PARTITION BY request_id ORDER BY (same_artist AND same_level) DESC) AS priority,
			count(*) OVER (PARTITION BY request_id, (same_artist AND same_level)) AS total,
			row_number() OVER (PARTITION BY request_id ORDER BY same_artist DESC, same_level DESC,
				excerpt, level, composer, arranger, id) AS position
		FROM candidates
	)
	SELECT m.id, m.title, m.artist, m.level, COALESCE(c.exact,false), COALESCE(c.total,0),
		CASE WHEN c.id IS NOT NULL THEN json_build_object(
			'id', c.id, 'title', c.title, 'composer', c.composer, 'arranger', c.arranger,
			'level', c.level, 'excerpt', c.excerpt, 'pages', c.pages, 'price', c.price) END
	FROM mine m LEFT JOIN ranked c ON m.id=c.request_id AND c.priority=1 AND c.position<=6
	ORDER BY m.requested_order DESC, c.position`

func (s *Server) requestMatches(_ http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	if r.Header.Get("X-Piano-Account") != u.ID {
		return nil, conflict
	}
	rows, err := s.db.QueryContext(r.Context(), requestMatchesSQL, u.ID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []contracts.RequestMatch{}
	for rows.Next() {
		var req contracts.PieceRequest
		var candidate []byte
		var exact bool
		var total int
		if err := rows.Scan(&req.ID, &req.Title, &req.Artist, &req.Level, &exact, &total, &candidate); err != nil {
			return nil, err
		}
		if len(result) == 0 || result[len(result)-1].Request.ID != req.ID {
			result = append(result, contracts.RequestMatch{
				Request: req, Total: total, Status: "none", Editions: []contracts.RequestEdition{},
			})
		}
		if candidate == nil {
			continue
		}
		var edition contracts.RequestEdition
		if err := json.Unmarshal(candidate, &edition); err != nil {
			return nil, err
		}
		match := &result[len(result)-1]
		match.Editions = append(match.Editions, edition)
		match.Status = "options"
		if exact && total == 1 {
			match.Status = "exact"
			if edition.Excerpt {
				match.Status = "excerpt"
			}
		}
	}
	return result, rows.Err()
}
