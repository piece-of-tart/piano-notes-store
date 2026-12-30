package market

import (
	"context"
	"database/sql"
	"errors"
	"io"
	"net/http"
	"strings"
	"unicode/utf8"

	"piano/contracts"
)

const maxPDF = 15 << 20
const maxMIDI = 2 << 20

var filesTooLarge = failure{http.StatusRequestEntityTooLarge, "Лимит для PDF — 15 МиБ, для MIDI — 2 МиБ"}

func formFile(r *http.Request, field string, max int64) ([]byte, error) {
	files := r.MultipartForm.File[field]
	if len(files) == 0 {
		return nil, nil
	}
	if len(files) != 1 || files[0].Size == 0 {
		return nil, invalid("Приложите по одному непустому PDF и MIDI")
	}
	if files[0].Size > max {
		return nil, filesTooLarge
	}
	f, err := files[0].Open()
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return io.ReadAll(f)
}

func scoreFields(r *http.Request) (contracts.Score, error) {
	f := r.PostForm
	v := contracts.Score{
		ID: f.Get("id"), WorkID: f.Get("workId"), Title: strings.TrimSpace(f.Get("title")),
		Composer: strings.TrimSpace(f.Get("composer")), Arranger: strings.TrimSpace(f.Get("arranger")),
	}
	if f.Get("rights") != "true" {
		return v, invalid("Подтвердите права на материалы")
	}
	if v.Title == "" || v.Composer == "" {
		return v, invalid("Заполните название и имя композитора")
	}
	for _, text := range []string{v.Title, v.Composer, v.Arranger, v.ID, v.WorkID} {
		if utf8.RuneCountInString(text) > 160 || !utf8.ValidString(text) || strings.ContainsRune(text, 0) {
			return v, invalid("Проверьте текстовые поля. Лимит — 160 символов")
		}
	}
	var err error
	if v.Level, err = number(f, "level", 0, 1, 3); err != nil || v.Level == 0 {
		return v, invalid("Выберите сложность от 1 до 3")
	}
	if v.Cover, err = number(f, "cover", 1, 1, 36); err != nil {
		return v, err
	}
	if v.Price, err = number(f, "price", 0, 1, 100000000); err != nil || v.Price == 0 {
		return v, invalid("Укажите цену от 1 до 100 000 000 копеек")
	}
	if f.Has("excerpt") {
		value := f.Get("excerpt")
		if len(f["excerpt"]) != 1 || (value != "true" && value != "false") {
			return v, invalid("Укажите, является ли издание учебным фрагментом")
		}
		v.Excerpt = value == "true"
	}
	if f.Has("tonality") {
		v.Tonality = f.Get("tonality")
		if len(f["tonality"]) != 1 || (v.Tonality != "" && !tonalityCode.MatchString(v.Tonality)) {
			return v, invalid("Укажите конкретную тональность издания или оставьте поле пустым")
		}
	}
	v.Genres, err = publicationGenres(f["genres"])
	return v, err
}

func (s *Server) upload(w http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	r.Body = http.MaxBytesReader(w, r.Body, maxPDF+maxMIDI+(1<<20))
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		var limit *http.MaxBytesError
		if errors.As(err, &limit) {
			return nil, filesTooLarge
		}
		return nil, invalid("Проверьте формат и размер файлов. Лимиты — 15 МиБ для PDF и 2 МиБ для MIDI")
	}
	defer r.MultipartForm.RemoveAll()
	v, err := scoreFields(r)
	if err != nil {
		return nil, err
	}
	parent := r.PostForm.Get("arrangementOf")
	if parent != "" && (v.ID != "" || v.WorkID != "" || !editionID.MatchString(parent)) {
		return nil, invalid("Связать с пьесой можно только новую аранжировку")
	}
	pdf, err := formFile(r, "pdf", maxPDF)
	if err != nil {
		return nil, err
	}
	midi, err := formFile(r, "midi", maxMIDI)
	if err != nil {
		return nil, err
	}
	if (pdf == nil) != (midi == nil) {
		return nil, invalid("PDF и MIDI загружаются вместе")
	}
	ctx := r.Context()
	err = transaction(ctx, s.db, func(tx *sql.Tx) error {
		if v.ID != "" {
			var work, state, tonality string
			var excerpt bool
			err := tx.QueryRowContext(ctx, `
				SELECT w.id,s.state,s.excerpt,s.tonality FROM scores s JOIN works w ON w.id=s.work_id WHERE s.id=$1 AND w.seller_id=$2 FOR UPDATE OF s`,
				v.ID, u.ID).Scan(&work, &state, &excerpt, &tonality)
			if err != nil {
				return err
			}
			if (state != "draft" && state != "ready") || (v.WorkID != "" && v.WorkID != work) {
				return conflict
			}
			// Older clients can still edit metadata or replace files.
			if !r.PostForm.Has("excerpt") {
				v.Excerpt = excerpt
			}
			if !r.PostForm.Has("tonality") {
				v.Tonality = tonality
			}
			if pdf == nil {
				// Metadata edits preserve processed files, including on an
				// edition returned by a moderator for corrections.
				_, err = tx.ExecContext(ctx, `
					UPDATE scores SET title=$2,composer=$3,arranger=$4,level=$5,price=$6,cover=$7,
					genres=COALESCE($8::text[],genres),excerpt=$9,tonality=$10,
					rights_at=now(),state=CASE WHEN pages>0 THEN 'ready' ELSE 'draft' END,
					reason=CASE WHEN pages>0 THEN '' ELSE reason END WHERE id=$1`,
					v.ID, v.Title, v.Composer, v.Arranger, v.Level, v.Price, v.Cover, v.Genres, v.Excerpt, v.Tonality)
				return err
			}
		} else if parent != "" {
			// A new arrangement is a separate work, never a revision of
			// the source edition. Only its own seller can extend a family.
			root, err := newArrangementRoot(ctx, tx, parent, u.ID, v)
			if err != nil {
				return err
			}
			if err := tx.QueryRowContext(ctx, "INSERT INTO works(seller_id,arrangement_of) VALUES ($1,$2) RETURNING id", u.ID, root).Scan(&v.WorkID); err != nil {
				return err
			}
		} else if v.WorkID != "" {
			var ok bool
			if err := tx.QueryRowContext(ctx, `
				SELECT EXISTS (SELECT 1 FROM works w JOIN scores s ON w.id=s.work_id
				WHERE w.id=$1 AND w.seller_id=$2 AND s.state IN ('published','unlisted'))`,
				v.WorkID, u.ID).Scan(&ok); err != nil {
				return err
			}
			if !ok {
				return missing
			}
		} else {
			if err := tx.QueryRowContext(ctx, "INSERT INTO works(seller_id) VALUES ($1) RETURNING id", u.ID).Scan(&v.WorkID); err != nil {
				return err
			}
		}

		// Choose a fresh prefix on every attempt. A stale worker can never
		// overwrite files for a corrected or already purchased edition.
		prefix := ""
		v.State = "draft"
		if pdf != nil {
			prefix = "uploads/" + randomID()
			if err := s.store.Put(ctx, prefix+"/score.pdf", pdf); err != nil {
				return err
			}
			if err := s.store.Put(ctx, prefix+"/score.mid", midi); err != nil {
				return err
			}
			v.State = "processing"
		}
		if v.ID == "" {
			return tx.QueryRowContext(ctx, `
				INSERT INTO scores(work_id,title,composer,arranger,level,price,cover,prefix,state,genres,excerpt,tonality)
				VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,COALESCE($10::text[],'{}'),$11,$12) RETURNING id`,
				v.WorkID, v.Title, v.Composer, v.Arranger, v.Level, v.Price, v.Cover, prefix, v.State, v.Genres, v.Excerpt, v.Tonality).Scan(&v.ID)
		}
		_, err := tx.ExecContext(ctx, `
			UPDATE scores SET title=$2,composer=$3,arranger=$4,level=$5,price=$6,cover=$7,prefix=$8,state=$9,
			genres=COALESCE($10::text[],genres),excerpt=$11,tonality=$12,
			rights_at=now(),reason='',duration_ms=0,preview_ms=0,pages=0,keyboard_low=NULL,keyboard_high=NULL,
			storage_failures=0,lease=NULL,lease_until=NULL WHERE id=$1`,
			v.ID, v.Title, v.Composer, v.Arranger, v.Level, v.Price, v.Cover, prefix, v.State, v.Genres, v.Excerpt, v.Tonality)
		return err
	})
	if err != nil {
		return nil, err
	}
	return s.getScore(ctx, u, v.ID)
}

type change struct{ role, from, to, label string }

var transitions = map[string]change{
	"submit":  {"seller", "ready", "in_review", "Отправлено на проверку"},
	"approve": {"moderator", "in_review", "published", "Опубликовано"},
	"reject":  {"moderator", "in_review", "draft", "Отклонено"},
	"unlist":  {"moderator", "published", "unlisted", "Снято с продажи"},
}

func history(ctx context.Context, tx *sql.Tx, id, actor, label, reason string) error {
	_, err := tx.ExecContext(ctx, `
		INSERT INTO score_history(score_id,actor,action,reason) VALUES ($1,NULLIF($2,''),$3,$4)`,
		id, actor, label, reason)
	return err
}

func (s *Server) transition(w http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	action := r.PathValue("action")
	t, ok := transitions[action]
	if !ok {
		return nil, missing
	}
	if u.Role != t.role {
		return nil, forbidden
	}
	var payload struct {
		Reason string `json:"reason"`
	}
	if r.ContentLength != 0 {
		if err := readJSON(w, r, &payload); err != nil {
			return nil, err
		}
	}
	reason := strings.TrimSpace(payload.Reason)
	if (action == "reject" || action == "unlist") && reason == "" {
		return nil, invalid("Укажите причину решения")
	}
	if utf8.RuneCountInString(reason) > 1000 || strings.ContainsRune(reason, 0) {
		return nil, invalid("Укажите причину до 1000 символов")
	}
	id := r.PathValue("id")
	ctx := r.Context()
	err := transaction(ctx, s.db, func(tx *sql.Tx) error {
		// Lock the work before any version rows. Concurrent approvals must
		// retire the edition current at the time the lock is acquired.
		var work, seller, state, root string
		if err := tx.QueryRowContext(ctx, `SELECT id,seller_id,COALESCE(arrangement_of,id) FROM works
			WHERE id=(SELECT work_id FROM scores WHERE id=$1) FOR UPDATE`, id).Scan(&work, &seller, &root); err != nil {
			return err
		}
		if t.role == "seller" && seller != u.ID {
			return missing
		}
		if t.role == "moderator" && seller == u.ID {
			return forbidden
		}
		candidate := contracts.Score{WorkID: work}
		if err := tx.QueryRowContext(ctx, "SELECT state,title,composer,level FROM scores WHERE id=$1 FOR UPDATE", id).Scan(&state, &candidate.Title, &candidate.Composer, &candidate.Level); err != nil {
			return err
		}
		if state != t.from {
			return conflict
		}
		if action == "approve" || action == "submit" {
			if err := checkArrangement(ctx, tx, root, candidate); err != nil {
				return err
			}
		}
		if action == "approve" {
			_, err := tx.ExecContext(ctx, `
				WITH old AS (
					UPDATE scores SET state='unlisted',reason='Опубликована новая версия'
					WHERE work_id=$1 AND state='published' RETURNING id,reason
				) INSERT INTO score_history(score_id,actor,action,reason)
					SELECT id,$2,'Снято с продажи',reason FROM old`, work, u.ID)
			if err != nil {
				return err
			}
		}
		_, err := tx.ExecContext(ctx, `UPDATE scores SET state=$2,reason=$3,
			published_at=CASE WHEN $2='published' THEN now() ELSE published_at END WHERE id=$1`, id, t.to, reason)
		if err != nil {
			return err
		}
		return history(ctx, tx, id, u.ID, t.label, reason)
	})
	if err != nil {
		return nil, err
	}
	return s.getScore(ctx, u, id)
}

// Like transition, lock the selected work before its family root. Read its
// publication in a separate statement so an unlist that held the first
// lock is visible even if it committed while this transaction was waiting.
func newArrangementRoot(ctx context.Context, tx *sql.Tx, parent, sellerID string, v contracts.Score) (string, error) {
	var root string
	if err := tx.QueryRowContext(ctx, `
		SELECT COALESCE(arrangement_of,id) FROM works
		WHERE id=$1 AND seller_id=$2 FOR UPDATE`, parent, sellerID).Scan(&root); err != nil {
		return "", err
	}
	var published bool
	if err := tx.QueryRowContext(ctx, `
		SELECT EXISTS(SELECT 1 FROM scores WHERE work_id=$1 AND state='published')`, parent).Scan(&published); err != nil {
		return "", err
	}
	if !published {
		return "", missing
	}
	return root, checkArrangement(ctx, tx, root, v)
}

var (
	arrangementTitleConflict = invalid("Название и композитор должны совпадать у всех аранжировок пьесы")
	arrangementLevelConflict = invalid("Этот уровень уже опубликован. Выберите другую сложность или создайте новую версию издания")
)

// Serialize publication across siblings. Two concurrently approved drafts for
// the same difficulty must not make one another unreachable in the catalog.
func checkArrangement(ctx context.Context, tx *sql.Tx, root string, v contracts.Score) error {
	if _, err := tx.ExecContext(ctx, "SELECT id FROM works WHERE id=$1 FOR UPDATE", root); err != nil {
		return err
	}
	var conflictTitle, conflictLevel bool
	if err := tx.QueryRowContext(ctx, `
		SELECT COALESCE(bool_or(s.title<>$3 OR s.composer<>$4),false),
		       COALESCE(bool_or(s.level=$5),false)
		FROM works w JOIN scores s ON w.id=s.work_id
		WHERE COALESCE(w.arrangement_of,w.id)=$1 AND w.id<>$2 AND s.state='published'`,
		root, v.WorkID, v.Title, v.Composer, v.Level).Scan(&conflictTitle, &conflictLevel); err != nil {
		return err
	}
	if conflictTitle {
		return arrangementTitleConflict
	}
	if conflictLevel {
		return arrangementLevelConflict
	}
	return nil
}
