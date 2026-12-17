package market

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"piano/contracts"
)

// Keep the projection shared by readers, moderators and sellers free of
// account data, retry keys, order IDs and storage addresses.
const correctionSelect = `SELECT c.id,c.score_id,s.title,s.composer,s.arranger,s.level,s.excerpt,
	s.state='unlisted',c.kind,c.page,c.position_ms,c.bar,c.hand,c.status,c.created_at
	FROM corrections c JOIN scores s ON s.id=c.score_id JOIN works w ON w.id=s.work_id `

func readCorrection(row scanner) (contracts.Correction, error) {
	var c contracts.Correction
	var created time.Time
	err := row.Scan(&c.ID, &c.ScoreID, &c.Title, &c.Composer, &c.Arranger, &c.Level, &c.Excerpt,
		&c.Unlisted, &c.Kind, &c.Page, &c.PositionMs, &c.Bar, &c.Hand, &c.Status, &created)
	c.CreatedAt = created.UTC().Format(time.RFC3339)
	return c, err
}

func (s *Server) listCorrections(ctx context.Context, filter string, args ...any) ([]contracts.Correction, error) {
	rows, err := s.db.QueryContext(ctx, correctionSelect+filter, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []contracts.Correction{}
	for rows.Next() {
		c, err := readCorrection(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, c)
	}
	return items, rows.Err()
}

type correctionInput struct {
	Key, Kind, Hand string
	Page            int
	PositionMs, Bar *int
}

func readCorrectionInput(w http.ResponseWriter, r *http.Request) (correctionInput, error) {
	var v correctionInput
	var fields map[string]json.RawMessage
	if err := readJSON(w, r, &fields); err != nil {
		return v, err
	}
	// Explicit nulls and unknown fields (including text and contact details)
	// must be rejected. A position of zero is different from no position.
	allowed := map[string]any{
		"key": &v.Key, "kind": &v.Kind, "page": &v.Page,
		"positionMs": &v.PositionMs, "bar": &v.Bar, "hand": &v.Hand,
	}
	for name, raw := range fields {
		target, ok := allowed[name]
		if !ok || string(raw) == "null" || json.Unmarshal(raw, target) != nil {
			return v, invalid("Проверьте поля замечания")
		}
	}
	if !editionID.MatchString(v.Key) {
		return v, invalid("Проверьте ключ отправки")
	}
	switch v.Kind {
	case "notation", "legibility", "audio", "mismatch":
	default:
		return v, invalid("Выберите вид ошибки")
	}
	if v.Page < 1 || v.Page > 500 {
		return v, invalid("Проверьте страницу")
	}
	if v.Bar != nil && (*v.Bar < 1 || *v.Bar > 9999) {
		return v, invalid("Укажите номер такта от 1 до 9999")
	}
	if v.PositionMs != nil && (*v.PositionMs < 0 || *v.PositionMs >= 900000) {
		return v, invalid("Проверьте время в записи")
	}
	if _, ok := fields["hand"]; ok && v.Hand != "left" && v.Hand != "right" {
		return v, invalid("Выберите левую или правую руку")
	}
	return v, nil
}

func correctionAccount(r *http.Request, u *contracts.User) bool {
	values := r.Header.Values("X-Piano-Account")
	return len(values) == 1 && values[0] == u.ID
}

// Staff access permits investigation but does not confer a purchase. A
// withdrawn paid edition remains reportable by its original buyers.
func (s *Server) correctionAccess(ctx context.Context, tx *sql.Tx, u *contracts.User, id string, v *correctionInput) error {
	query := `SELECT s.pages,s.duration_ms,p.order_id IS NOT NULL OR (s.price=0 AND s.state='published')` +
		scoreSource + ` WHERE s.id=$3 AND ` + savedEdition
	read := s.db.QueryRowContext
	if tx != nil {
		// A free edition cannot be withdrawn between the check and insertion.
		query += " FOR SHARE OF s"
		read = tx.QueryRowContext
	}
	viewerID, mod := viewer(u)
	var pages, duration int
	var allowed bool
	if err := read(ctx, query, viewerID, mod, id).Scan(&pages, &duration, &allowed); err != nil {
		return err
	}
	if !allowed {
		return forbidden
	}
	if v != nil && (v.Page > pages || (v.PositionMs != nil && *v.PositionMs >= duration)) {
		return invalid("Проверьте страницу и время в этом издании")
	}
	return nil
}

func (s *Server) editionCorrections(w http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	if !correctionAccount(r, u) {
		return nil, conflict
	}
	ctx, scoreID := r.Context(), r.PathValue("id")
	if r.Method != http.MethodPost {
		if err := s.correctionAccess(ctx, nil, u, scoreID, nil); err != nil {
			return nil, err
		}
		return s.listCorrections(ctx, "WHERE c.reader_id=$1 AND c.score_id=$2 ORDER BY c.created_at DESC,c.id", u.ID, scoreID)
	}
	v, err := readCorrectionInput(w, r)
	if err != nil {
		return nil, err
	}
	var id string
	err = transaction(ctx, s.db, func(tx *sql.Tx) error {
		// Serialize only this reader's quota, across all scores and API instances.
		if _, err := tx.ExecContext(ctx, "SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE", u.ID); err != nil {
			return err
		}
		if err := s.correctionAccess(ctx, tx, u, scoreID, &v); err != nil {
			return err
		}
		args := []any{u.ID, v.Key, scoreID, v.Kind, v.Page, v.PositionMs, v.Bar, v.Hand}
		err := tx.QueryRowContext(ctx, `
			INSERT INTO corrections(reader_id,idem_key,score_id,kind,page,position_ms,bar,hand)
			VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
			ON CONFLICT (reader_id,idem_key) DO NOTHING RETURNING id`, args...).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			// A retry may arrive after a moderator has already decided the report.
			var same bool
			if err := tx.QueryRowContext(ctx, `
				SELECT id,score_id=$3 AND kind=$4 AND page=$5 AND position_ms IS NOT DISTINCT FROM $6
					AND bar IS NOT DISTINCT FROM $7 AND hand=$8
				FROM corrections WHERE reader_id=$1 AND idem_key=$2`, args...).Scan(&id, &same); err != nil {
				return err
			}
			if !same {
				return conflict
			}
			return nil
		}
		if err != nil {
			return err
		}
		var minute, day int
		if err := tx.QueryRowContext(ctx, `
			SELECT count(*) FILTER (WHERE created_at>statement_timestamp()-interval '1 minute'),count(*)
			FROM corrections WHERE reader_id=$1 AND created_at>statement_timestamp()-interval '24 hours'`,
			u.ID).Scan(&minute, &day); err != nil {
			return err
		}
		if day > 20 {
			return failure{http.StatusTooManyRequests, "За 24 часа можно отправить до 20 замечаний. Попробуйте позже."}
		}
		if minute > 5 {
			return failure{http.StatusTooManyRequests, "За минуту можно отправить до пяти замечаний. Подождите минуту."}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	return readCorrection(s.db.QueryRowContext(ctx, correctionSelect+"WHERE c.id=$1 AND c.reader_id=$2", id, u.ID))
}

func (s *Server) correctionQueue(_ http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	if !correctionAccount(r, u) {
		return nil, conflict
	}
	if u.Role != "moderator" && u.Role != "seller" {
		return nil, forbidden
	}
	params := r.URL.Query()
	if len(params["limit"]) > 1 || len(params["offset"]) > 1 {
		return nil, invalid("Укажите размер и начало страницы один раз")
	}
	limit, err := number(params, "limit", 50, 1, 100)
	if err != nil {
		return nil, err
	}
	offset, err := number(params, "offset", 0, 0, 2147483647)
	if err != nil {
		return nil, err
	}
	if u.Role == "seller" {
		return s.listCorrections(r.Context(), `WHERE w.seller_id=$3 AND c.status='confirmed'
			ORDER BY c.created_at DESC,c.id LIMIT $1 OFFSET $2`, limit, offset, u.ID)
	}
	return s.listCorrections(r.Context(), `ORDER BY (c.status='pending') DESC,c.created_at DESC,c.id
		LIMIT $1 OFFSET $2`, limit, offset)
}

func (s *Server) decideCorrection(w http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	if !correctionAccount(r, u) {
		return nil, conflict
	}
	var decision struct {
		Status string `json:"status"`
	}
	if err := readJSON(w, r, &decision); err != nil {
		return nil, err
	}
	if decision.Status != "confirmed" && decision.Status != "unverified" {
		return nil, invalid("Укажите результат проверки")
	}
	ctx, id := r.Context(), r.PathValue("id")
	err := transaction(ctx, s.db, func(tx *sql.Tx) error {
		var status string
		var own bool
		if err := tx.QueryRowContext(ctx, `
			SELECT c.status,c.reader_id=$2 OR w.seller_id=$2 FROM corrections c
			JOIN scores s ON s.id=c.score_id JOIN works w ON w.id=s.work_id
			WHERE c.id=$1 FOR UPDATE OF c`, id, u.ID).Scan(&status, &own); err != nil {
			return err
		}
		if own {
			return forbidden
		}
		if status == decision.Status {
			return nil
		}
		if status != "pending" {
			return conflict
		}
		_, err := tx.ExecContext(ctx, "UPDATE corrections SET status=$2 WHERE id=$1", id, decision.Status)
		return err
	})
	if err != nil {
		return nil, err
	}
	return readCorrection(s.db.QueryRowContext(ctx, correctionSelect+"WHERE c.id=$1", id))
}
