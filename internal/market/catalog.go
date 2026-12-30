package market

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"piano/contracts"
)

// Keep authorization in the query, including for earlier editions in a library.
// Staff notes and rejection reasons must not be sent to a customer.
const scoreSource = ` FROM scores s JOIN works w ON w.id=s.work_id
	LEFT JOIN purchases p ON p.score_id=s.id AND p.buyer_id=$1 `
const isStaff = `(w.seller_id=$1 OR $2::boolean)`
const mayReadFull = `(` + isStaff + ` OR p.order_id IS NOT NULL OR (s.price=0 AND s.state='published'))`
const scoreSelect = `SELECT s.id,s.work_id,s.title,s.composer,s.arranger,s.excerpt,s.tonality,s.level,s.price,
	s.cover,s.pages,s.duration_ms,s.preview_ms,s.keyboard_low,s.keyboard_high,s.state,to_json(s.genres),
	CASE WHEN ` + isStaff + ` THEN s.reason ELSE '' END, ` + mayReadFull + `,
	CASE WHEN ` + isStaff + ` THEN
		COALESCE((SELECT json_agg(to_char(h.created_at AT TIME ZONE 'UTC','DD.MM.YYYY HH24:MI') || ' UTC · ' ||
			h.action || CASE WHEN h.reason='' THEN '' ELSE ' — '||h.reason END ORDER BY h.id DESC)
			FROM score_history h WHERE h.score_id=s.id),'[]'::json)
		ELSE '[]'::json END,
	CASE WHEN s.state='published' THEN (
		SELECT json_agg(json_build_object('id',a.id,'level',a.level,'arranger',a.arranger,'excerpt',a.excerpt,
			'tonality',a.tonality,
			'price',a.price,'pages',a.pages,'durationMs',a.duration_ms,'original',f.arrangement_of IS NULL,
			'keyboard',CASE WHEN a.keyboard_low IS NOT NULL THEN
			    json_build_object('low',a.keyboard_low,'high',a.keyboard_high) END) ORDER BY a.level,a.id)
		FROM works f JOIN scores a ON a.work_id=f.id
		WHERE COALESCE(f.arrangement_of,f.id)=COALESCE(w.arrangement_of,w.id) AND a.state='published'
		HAVING count(*)>1
	) END ` + scoreSource

func viewer(u *contracts.User) (string, bool) {
	if u == nil {
		return "", false
	}
	return u.ID, u.Role == "moderator"
}

// A stale tab may send cookies for a different account. The optional header
// checks the session resolved by the server, never grants access itself.
func matchesAccount(r *http.Request, u *contracts.User) bool {
	account := r.Header.Get("X-Piano-Account")
	if account == "" {
		return true
	}
	if u == nil {
		return account == "guest"
	}
	return account == u.ID
}

type scanner interface{ Scan(...any) error }

func readScore(row scanner) (contracts.Score, error) {
	var v contracts.Score
	var genres, history, arrangements []byte
	var low, high *int
	err := row.Scan(&v.ID, &v.WorkID, &v.Title, &v.Composer, &v.Arranger, &v.Excerpt, &v.Tonality, &v.Level, &v.Price,
		&v.Cover, &v.Pages, &v.DurationMs, &v.PreviewMs, &low, &high, &v.State, &genres, &v.Reason, &v.Owned, &history, &arrangements)
	if low != nil && high != nil {
		v.Keyboard = &contracts.Keyboard{Low: *low, High: *high}
	}
	if err == nil {
		err = json.Unmarshal(genres, &v.Genres)
	}
	if err == nil {
		err = json.Unmarshal(history, &v.History)
	}
	if err == nil && len(arrangements) > 0 {
		err = json.Unmarshal(arrangements, &v.Arrangements)
	}
	return v, err
}

func (s *Server) getScore(ctx context.Context, u *contracts.User, id string) (contracts.Score, error) {
	viewerID, mod := viewer(u)
	return readScore(s.db.QueryRowContext(ctx, scoreSelect+`
		WHERE s.id=$3 AND (s.state='published' OR `+mayReadFull+`)`, viewerID, mod, id))
}

func (s *Server) score(_ http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	if !matchesAccount(r, u) {
		return nil, conflict
	}
	return s.getScore(r.Context(), u, r.PathValue("id"))
}

func (s *Server) Access(ctx context.Context, u *contracts.User, id string) (string, bool, error) {
	viewerID, mod := viewer(u)
	var prefix string
	var full bool
	err := s.db.QueryRowContext(ctx, `
		SELECT s.prefix,`+mayReadFull+scoreSource+`
		WHERE s.id=$3 AND s.pages>0 AND (s.state='published' OR `+mayReadFull+`)`,
		viewerID, mod, id).Scan(&prefix, &full)
	return prefix, full, err
}

func (s *Server) scores(ctx context.Context, u *contracts.User, filter string, args ...any) ([]contracts.Score, error) {
	return queryScores(ctx, s.db, u, filter, args...)
}

type scoreQueryer interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}

func queryScores(ctx context.Context, db scoreQueryer, u *contracts.User, filter string, args ...any) ([]contracts.Score, error) {
	viewerID, mod := viewer(u)
	rows, err := db.QueryContext(ctx, scoreSelect+filter, append([]any{viewerID, mod}, args...)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	result := []contracts.Score{}
	for rows.Next() {
		v, err := readScore(rows)
		if err != nil {
			return nil, err
		}
		result = append(result, v)
	}
	return result, rows.Err()
}

func number(params url.Values, key string, def, min, max int) (int, error) {
	value := params.Get(key)
	if value == "" {
		return def, nil
	}
	n, err := strconv.Atoi(value)
	if err != nil || n < min || n > max {
		return 0, invalid("Некорректное значение " + key)
	}
	return n, nil
}

var editionID = regexp.MustCompile(`^[a-zA-Z0-9-]{1,128}$`)

var catalogFilter = ` WHERE s.state='published'
	AND ($4=0 OR s.level=$4) AND s.price<=$5
	AND (cardinality($6::text[])=0 OR s.id=ANY($6))
	AND ($7='' OR $7=ANY(s.genres))
	AND ($9::int < 0 OR (s.keyboard_low >= $9 AND s.keyboard_high <= $10))
	AND ($11=0 OR s.pages<=$11) AND ($12=0 OR s.duration_ms<=$12)
	AND (NOT $13::boolean OR NOT s.excerpt)
	AND (cardinality($14::text[])=0 OR s.id=ANY($14))` + searchFilter

const matchesTonality = `CASE $15::text
		WHEN '' THEN true
		WHEN 'major' THEN s.tonality<>'' AND right(s.tonality,1)<>'m'
		WHEN 'minor' THEN right(s.tonality,1)='m'
		ELSE s.tonality=$15 END`

func (s *Server) catalog(_ http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	if !matchesAccount(r, u) {
		return nil, conflict
	}
	ctx := r.Context()
	params := r.URL.Query()
	q := strings.TrimSpace(params.Get("q"))
	if utf8.RuneCountInString(q) > 200 || strings.ContainsRune(q, 0) || !utf8.ValidString(q) {
		return nil, invalid("Проверьте поисковый запрос")
	}
	aliases := "{}"
	if q != "" {
		aliases = workAliases
	}
	low, high, err := keyboardFilter(params)
	if err != nil {
		return nil, err
	}
	tonality, err := tonalityFilter(params)
	if err != nil {
		return nil, err
	}
	genre := params.Get("genre")
	if len(params["genre"]) > 1 || (genre != "" && !validGenre(genre)) {
		return nil, invalid("Выберите один жанр или настроение из списка")
	}
	withGenre := params.Get("withGenre")
	if params.Has("withGenre") && (len(params["withGenre"]) != 1 || genre == "" || genre == withGenre || !validGenre(withGenre)) {
		return nil, invalid("Выберите второй, отличный от первого, жанр или настроение")
	}
	composer := []string{}
	if params.Has("composer") {
		composer = composerEditions[params.Get("composer")]
		if len(params["composer"]) != 1 || len(composer) == 0 {
			return nil, invalid("Выберите композитора из списка")
		}
	}
	arranged, err := catalogFlag(params, "arranged")
	if err != nil {
		return nil, err
	}
	complete, err := catalogFlag(params, "complete")
	if err != nil {
		return nil, err
	}
	facets, err := catalogFlag(params, "facets")
	if err != nil {
		return nil, err
	}
	tonalityFacets, err := catalogFlag(params, "tonalityFacets")
	if err != nil {
		return nil, err
	}
	examples, err := catalogFlag(params, "moodExamples")
	if err != nil {
		return nil, err
	}
	pages, err := catalogMaximum(params, "maxPages", 500)
	if err != nil {
		return nil, err
	}
	duration, err := catalogMaximum(params, "maxDuration", 900)
	if err != nil {
		return nil, err
	}
	level, err := number(params, "level", 0, 1, 3)
	if err != nil {
		return nil, err
	}
	price, err := number(params, "maxPrice", 100000000, 0, 100000000)
	if err != nil {
		return nil, err
	}
	page, err := number(params, "page", 1, 1, 1000000)
	if err != nil {
		return nil, err
	}
	limit, err := number(params, "limit", 12, 1, 100)
	if err != nil {
		return nil, err
	}
	ids := []string{}
	if params.Has("ids") {
		ids = strings.Split(params.Get("ids"), ",")
		if len(ids) > 100 {
			return nil, invalid("Слишком много изданий в подборке")
		}
		for _, id := range ids {
			if !editionID.MatchString(id) {
				return nil, invalid("Проверьте номера изданий")
			}
		}
	}
	editionOrder := "w.arrangement_of IS NOT NULL, s.level, s.id"
	var order string
	switch params.Get("sort") {
	case "", "popular":
		// Keep the original display order for paid scores. Free scores follow
		// in catalog order so repeated cover art stays spread across pages.
		order = "(SELECT count(*) FROM purchases sold WHERE sold.score_id=s.id) DESC, CASE WHEN s.price>0 THEN s.cover END ASC NULLS LAST"
	case "new":
		// A new arrangement should surface even when its original still
		// matches. Keep the usual edition preference for simultaneous releases.
		order = "s.published_at DESC NULLS LAST"
		editionOrder = order + ", " + editionOrder
	case "asc":
		order = "s.price ASC"
	case "desc":
		order = "s.price DESC"
	case "selection":
		if len(ids) == 0 {
			return nil, invalid("Выберите подборку")
		}
		order = "array_position($6::text[],s.id)"
	default:
		return nil, invalid("Неизвестный порядок сортировки")
	}
	// Match filters before picking an edition, and group before pagination.
	// A user's saved IDs and curated selections must always resolve exactly.
	filter := catalogFilter
	if arranged {
		// The requested level must match the displayed score. Its siblings
		// may be at other levels or prices, but must also be public.
		filter += ` AND EXISTS (
			SELECT 1 FROM works f JOIN scores a ON a.work_id=f.id
			WHERE COALESCE(f.arrangement_of,f.id)=COALESCE(w.arrangement_of,w.id)
				AND a.state='published' AND a.level<>s.level)`
	}
	terms, tones := searchTerms(q)
	args := []any{terms, level, price, ids, genre, aliases, low, high, pages, duration * 1000, complete, composer, tonality, tones}
	// A publish or withdrawal halfway through this request must not give
	// the customer a page that disagrees with its total or filter counts.
	tx, err := s.catalogSnapshot(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	totals, err := catalogTotals(ctx, tx, filter, args, withGenre, facets, tonalityFacets)
	if err != nil {
		return nil, err
	}
	filter += ` AND ` + matchesTonality
	var moods map[string]contracts.Score
	if examples {
		moods, err = catalogMoodExamples(ctx, tx, u, filter, args)
		if err != nil {
			return nil, err
		}
	}
	filter += ` AND ($17::text='' OR $17=ANY(s.genres))`
	if len(ids) == 0 {
		filter = ` WHERE s.id IN (
			SELECT DISTINCT ON (COALESCE(w.arrangement_of,w.id)) s.id
			FROM scores s JOIN works w ON w.id=s.work_id ` + filter + `
			ORDER BY COALESCE(w.arrangement_of,w.id), ` + editionOrder + `)`
	}
	items, err := queryScores(ctx, tx, u, filter+" ORDER BY "+order+",s.id LIMIT $18 OFFSET $19", append(args, withGenre, limit, (page-1)*limit)...)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	result := map[string]any{"items": items, "total": totals.total}
	if facets {
		result["genreCounts"] = totals.genres
	}
	if tonalityFacets {
		result["tonalityCounts"] = totals.tonalities
	}
	if examples {
		result["moodExamples"] = moods
	}
	return result, nil
}

func (s *Server) studio(_ http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	return s.scores(r.Context(), u, " WHERE w.seller_id=$1 ORDER BY s.created_at DESC")
}
func (s *Server) moderation(_ http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	return s.scores(r.Context(), u, " WHERE s.state IN ('in_review','published') ORDER BY s.state,s.created_at DESC")
}
func (s *Server) library(_ http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	if !matchesAccount(r, u) {
		return nil, conflict
	}
	return s.scores(r.Context(), u, " WHERE p.order_id IS NOT NULL ORDER BY p.purchased_at DESC")
}

func DemoScoreID(number int) string {
	return fmt.Sprintf("10000000-0000-4000-8000-%012d", number)
}

// Keep the twelve dedicated illustrations. Reassign repeated prints within
// a composer or a default gallery page. The old twelve-print rotation lets
// the seed recognise unchanged demo artwork.
var demoIllustrations = map[int]int{
	21: 13, 74: 14, 49: 15, 26: 16, 34: 17, 62: 18,
	59: 19, 40: 20, 17: 21, 58: 22, 86: 23, 19: 24,

	// Beethoven: minuet, Sonata No. 19 and the outer movements of the Pathétique.
	60: 14, 73: 22, 109: 15, 110: 8, 111: 21,
	// Burgmüller: eight repeated prints among the first eighteen studies.
	47: 16, 55: 20, 85: 14, 92: 17, 95: 18, 97: 24, 99: 23, 100: 19,
	// Tchaikovsky, Debussy, Handel, Bach, Grieg, Schubert, Chopin and Joplin.
	38: 21, 39: 23, 53: 24, 77: 13, 68: 2, 82: 18, 114: 17, 115: 20, 118: 1,
	// Pineapple Rag and the Beethoven and Chopin sonata finales.
	120: 14, 121: 19, 122: 23,
	// Anna Magdalena's notebook, Handel's trio and Czerny's exercise.
	123: 15, 124: 16, 125: 18, 126: 21, 127: 13,
	131: 1, 132: 2, 133: 3, 134: 5, 135: 6, 136: 8,
	137: 9, 138: 10, 139: 12, 140: 14, 141: 15, 142: 16,
	143: 17, 144: 18, 145: 19, 146: 21, 147: 22, 148: 23,
	149: 1, 150: 2, 151: 3, 152: 4, 153: 6, 154: 7,
	155: 9, 156: 10, 157: 11, 158: 14, 159: 15, 160: 16,
	161: 17, 162: 19,
	163: 1, 164: 3, 165: 4, 166: 5, 167: 6, 168: 9,
	169: 10, 170: 11, 171: 15, 172: 16, 173: 17,
	174: 18, 175: 19, 176: 20, 177: 21, 178: 22,
	179: 1, 180: 2, 181: 3, 182: 4, 183: 5, 184: 7,
	185: 6, 186: 8, 187: 10, 188: 11,
	189: 1, 190: 2, 191: 3, 192: 4,
	193: 24, 194: 25, 195: 26, 196: 27, 197: 28, 198: 29,
	199: 6, 200: 8,
	201: 2, 202: 5, 203: 6, 204: 7, 205: 13, 206: 16,
	207: 17,
	208: 24, 209: 25, 210: 26, 211: 27, 212: 28, 213: 29,
	214: 30, 215: 31, 216: 32, 217: 33, 218: 34, 219: 35,
	220: 18, 221: 20, 222: 23, 223: 24, 224: 25, 225: 26,
	226: 27, 227: 28, 228: 29, 229: 30, 230: 31,
	231: 20, 232: 1, 233: 2, 234: 3, 235: 4, 236: 5,
	237: 2,
}

func DemoCover(number int) int {
	if cover, ok := demoIllustrations[number]; ok {
		return cover
	}
	return (number-1)%12 + 1
}

func (s *Server) PublishDemo(ctx context.Context, sellerID string, v contracts.Score, prefix string) error {
	return s.PublishDemoArrangement(ctx, sellerID, v, prefix, "")
}

func (s *Server) PublishDemoArrangement(ctx context.Context, sellerID string, v contracts.Score, prefix, parent string) error {
	if v.WorkID == "" {
		v.WorkID = v.ID
	}
	return transaction(ctx, s.db, func(tx *sql.Tx) error {
		if parent != "" {
			// A repeated seed only refreshes metadata on the exact edition.
			// Withdrawn or superseded editions must stay withdrawn.
			var existing bool
			if err := tx.QueryRowContext(ctx, `
				SELECT EXISTS(SELECT 1 FROM scores WHERE id=$1 AND work_id=$2)`, v.ID, v.WorkID).Scan(&existing); err != nil {
				return err
			}
			if !existing {
				root, err := newArrangementRoot(ctx, tx, parent, sellerID, v)
				switch err {
				case missing, arrangementTitleConflict, arrangementLevelConflict:
					// Respect sales and editorial changes made since the original seed.
					return nil
				case nil:
					parent = root
				default:
					return err
				}
			}
		}
		_, err := tx.ExecContext(ctx, "INSERT INTO works(id,seller_id,arrangement_of) VALUES ($1,$2,NULLIF($3,'')) ON CONFLICT DO NOTHING", v.WorkID, sellerID, parent)
		if err != nil {
			return err
		}
		low, high := keyboardBounds(v.Keyboard)
		_, err = tx.ExecContext(ctx, `
			INSERT INTO scores(id,work_id,title,composer,arranger,level,price,cover,pages,duration_ms,preview_ms,prefix,genres,
				keyboard_low,keyboard_high,excerpt,tonality,state,published_at)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,COALESCE($13::text[],'{}'),$14,$15,$16,$17,'published',now())
			ON CONFLICT (id) DO UPDATE SET genres=EXCLUDED.genres,excerpt=EXCLUDED.excerpt,tonality=EXCLUDED.tonality,
				keyboard_low=EXCLUDED.keyboard_low,keyboard_high=EXCLUDED.keyboard_high
			WHERE scores.work_id=EXCLUDED.work_id AND scores.prefix=EXCLUDED.prefix
				AND (scores.genres,scores.keyboard_low,scores.keyboard_high,scores.excerpt,scores.tonality)
				IS DISTINCT FROM (EXCLUDED.genres,EXCLUDED.keyboard_low,EXCLUDED.keyboard_high,EXCLUDED.excerpt,EXCLUDED.tonality)`,
			v.ID, v.WorkID, v.Title, v.Composer, v.Arranger, v.Level, v.Price, v.Cover, v.Pages, v.DurationMs, v.PreviewMs, prefix, v.Genres, low, high, v.Excerpt, v.Tonality)
		if err != nil || parent != "" || v.ID != v.WorkID || prefix != "demo/"+v.ID {
			return err
		}
		// On reseed, replace only the original default on the seeded edition.
		// Preserve custom artwork, even when refreshing other metadata.
		for number, cover := range demoIllustrations {
			if v.Cover == cover && v.ID == DemoScoreID(number) {
				_, err = tx.ExecContext(ctx, `
					UPDATE scores SET cover=$2 FROM works w
					WHERE scores.id=$1 AND scores.work_id=w.id AND w.id=$1 AND w.seller_id=$3
						AND scores.prefix=$4 AND scores.cover=$5`,
					v.ID, cover, sellerID, prefix, (number-1)%12+1)
				break
			}
		}
		return err
	})
}
