package market

import (
	"net/http"

	"piano/contracts"
)

// An unlisted edition remains available to its buyers and authorized staff.
// Never substitute a later edition, which may have changed price or content.
const savedEdition = "(s.state='published' OR (s.state='unlisted' AND " + mayReadFull + "))"

func (s *Server) favorites(w http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	ctx := r.Context()
	if account := r.Header.Get("X-Piano-Account"); account != "" && account != u.ID {
		// Browser cookies may have changed in another tab since this UI loaded.
		return nil, conflict
	}
	if r.Method == http.MethodPost {
		var change struct {
			Action string   `json:"action"`
			IDs    []string `json:"scoreIds"`
		}
		if err := readJSON(w, r, &change); err != nil {
			return nil, err
		}
		ids := change.IDs
		if len(ids) == 0 || len(ids) > 100 || (change.Action != "import" && len(ids) != 1) {
			return nil, invalid("Проверьте список изданий")
		}
		for _, id := range ids {
			if !editionID.MatchString(id) {
				return nil, invalid("Некорректный номер издания")
			}
		}
		switch change.Action {
		case "add", "import":
			// A browser can hold obsolete IDs. Ignore inaccessible records when
			// importing and use a uniqueness constraint for retries and races.
			// Reverse the input so the first entry gets the largest saved_order.
			viewerID, mod := viewer(u)
			_, err := s.db.ExecContext(ctx, `
				INSERT INTO favorites(user_id,score_id)
				SELECT $1,s.id`+scoreSource+`
				JOIN unnest($3::text[]) WITH ORDINALITY AS wanted(id,position) ON wanted.id=s.id
				WHERE `+savedEdition+` ORDER BY wanted.position DESC
				ON CONFLICT (user_id,score_id) DO NOTHING`, viewerID, mod, ids)
			if err != nil {
				return nil, err
			}
		case "remove":
			if _, err := s.db.ExecContext(ctx, "DELETE FROM favorites WHERE user_id=$1 AND score_id=$2", u.ID, ids[0]); err != nil {
				return nil, err
			}
		default:
			return nil, invalid("Неизвестное действие с избранным")
		}

		items, err := s.savedScores(r, u)
		if change.Action == "add" && err == nil {
			for _, score := range items {
				if score.ID == ids[0] {
					return items, nil
				}
			}
			return nil, missing
		}
		return items, err
	}
	return s.savedScores(r, u)
}

func (s *Server) savedScores(r *http.Request, u *contracts.User) ([]contracts.Score, error) {
	return s.scores(r.Context(), u, `
		JOIN favorites f ON f.score_id=s.id AND f.user_id=$1
		WHERE `+savedEdition+` ORDER BY f.saved_order DESC`)
}
