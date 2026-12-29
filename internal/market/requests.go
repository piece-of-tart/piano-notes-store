package market

import (
	"context"
	"database/sql"
	"encoding/json"
	"net/http"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"

	"piano/contracts"
)

// Reject links and contact addresses, while allowing initials and names like AC/DC.
var requestLink = regexp.MustCompile(`(?i)@|//|www\.|(?:https?|ftp|mailto|data|javascript|tel|tg|spotify):|(?:^|[^\pL\pN.-])[\pL\pN-]+\.[\pL]{2,}(?:$|[^\pL\pN-])`)

func requestText(raw string) string {
	text := strings.Join(strings.Fields(raw), " ")
	if utf8.RuneCountInString(raw) > 120 || requestLink.MatchString(text) {
		return ""
	}
	for _, c := range text {
		if c == utf8.RuneError || unicode.IsControl(c) || unicode.Is(unicode.Cf, c) {
			return ""
		}
	}
	return text
}

// The two operations have disjoint fields. A removal must contain only an
// id, and an addition must never accept a client-selected id or user id.
func readPieceRequest(w http.ResponseWriter, r *http.Request) (contracts.PieceRequest, error) {
	var v contracts.PieceRequest
	var fields map[string]json.RawMessage
	if err := readJSON(w, r, &fields); err != nil {
		return v, err
	}
	var action string
	if json.Unmarshal(fields["action"], &action) != nil {
		return v, invalid("Проверьте действие с заявкой")
	}
	if action == "remove" {
		if len(fields) != 2 || json.Unmarshal(fields["id"], &v.ID) != nil || !editionID.MatchString(v.ID) {
			return v, invalid("Проверьте номер заявки")
		}
		return v, nil
	}
	if action != "add" || len(fields) != 4 || json.Unmarshal(fields["title"], &v.Title) != nil ||
		json.Unmarshal(fields["artist"], &v.Artist) != nil || json.Unmarshal(fields["level"], &v.Level) != nil {
		return v, invalid("Укажите название, исполнителя и уровень")
	}
	v.Title, v.Artist = requestText(v.Title), requestText(v.Artist)
	if v.Title == "" || v.Artist == "" {
		return v, invalid("Введите название и имя исполнителя без ссылок и адресов почты, до 120 символов в каждом поле")
	}
	if v.Level < 1 || v.Level > 3 {
		return v, invalid("Выберите сложность от 1 до 3")
	}
	return v, nil
}

func (s *Server) changePieceRequest(ctx context.Context, userID string, v contracts.PieceRequest) error {
	return transaction(ctx, s.db, func(tx *sql.Tx) error {
		// Serialize mutations per account. Check the cap after the conflict
		// check so retries still succeed even if all 20 slots are taken.
		if _, err := tx.ExecContext(ctx, "SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE", userID); err != nil {
			return err
		}
		if v.ID != "" {
			_, err := tx.ExecContext(ctx, "DELETE FROM piece_requests WHERE user_id=$1 AND id=$2", userID, v.ID)
			return err
		}
		// Older rows can have decomposed keys. Compare them under the same
		// account lock without rewriting display text or existing request IDs.
		if _, err := tx.ExecContext(ctx, `
			WITH wanted AS (
				SELECT normalize($4,NFC) AS title_key,normalize($5,NFC) AS artist_key
			)
			INSERT INTO piece_requests(user_id,title,artist,title_key,artist_key,level)
			SELECT $1,$2,$3,w.title_key,w.artist_key,$6 FROM wanted w
			WHERE NOT EXISTS (
				SELECT 1 FROM piece_requests p WHERE p.user_id=$1 AND p.level=$6
					AND normalize(p.title_key,NFC)=w.title_key
					AND normalize(p.artist_key,NFC)=w.artist_key
			)
			ON CONFLICT (user_id,title_key,artist_key,level) DO NOTHING`,
			userID, v.Title, v.Artist, strings.ToLower(v.Title), strings.ToLower(v.Artist), v.Level); err != nil {
			return err
		}
		var count int
		if err := tx.QueryRowContext(ctx, "SELECT count(*) FROM piece_requests WHERE user_id=$1", userID).Scan(&count); err != nil {
			return err
		}
		if count > 20 {
			return invalid("У вас уже 20 заявок. Отзовите одну, чтобы добавить новую")
		}
		return nil
	})
}

func (s *Server) pieceRequests(w http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	if account := r.Header.Get("X-Piano-Account"); account != "" && account != u.ID {
		return nil, conflict
	}
	if r.Method == http.MethodPost {
		v, err := readPieceRequest(w, r)
		if err != nil {
			return nil, err
		}
		if err := s.changePieceRequest(r.Context(), u.ID, v); err != nil {
			return nil, err
		}
	}
	rows, err := s.db.QueryContext(r.Context(), `
		SELECT id,title,artist,level FROM piece_requests WHERE user_id=$1 ORDER BY requested_order DESC`, u.ID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []contracts.PieceRequest{}
	for rows.Next() {
		var v contracts.PieceRequest
		if err := rows.Scan(&v.ID, &v.Title, &v.Artist, &v.Level); err != nil {
			return nil, err
		}
		items = append(items, v)
	}
	return items, rows.Err()
}

func (s *Server) requestSummary(_ http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	if account := r.Header.Get("X-Piano-Account"); account != "" && account != u.ID {
		return nil, conflict
	}
	// Historical duplicates remain in their owner's list but contribute one
	// vote. Show the spelling of the oldest active request in each group.
	rows, err := s.db.QueryContext(r.Context(), `
		WITH normalized AS (
			SELECT title,artist,level,user_id,requested_order,
				normalize(title_key,NFC) AS title_key,normalize(artist_key,NFC) AS artist_key
			FROM piece_requests
		), ballots AS (
			SELECT DISTINCT ON (title_key,artist_key,level,user_id) *
			FROM normalized ORDER BY title_key,artist_key,level,user_id,requested_order
		)
		SELECT title,artist,level,votes FROM (
			SELECT DISTINCT ON (title_key,artist_key,level) title,artist,level,title_key,artist_key,
				count(*) OVER (PARTITION BY title_key,artist_key,level) AS votes
			FROM ballots ORDER BY title_key,artist_key,level,requested_order
		) ranked ORDER BY votes DESC,artist_key,title_key,level LIMIT 100`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []contracts.RequestedPiece{}
	for rows.Next() {
		var v contracts.RequestedPiece
		if err := rows.Scan(&v.Title, &v.Artist, &v.Level, &v.Count); err != nil {
			return nil, err
		}
		items = append(items, v)
	}
	return items, rows.Err()
}
