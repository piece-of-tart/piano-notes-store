package market

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"piano/contracts"
	"piano/internal/editorial"
)

func editorialError(err error) error {
	switch {
	case errors.Is(err, editorial.ErrConflict):
		return conflict
	case errors.Is(err, editorial.ErrAsset), errors.Is(err, editorial.ErrEdition), errors.Is(err, editorial.ErrInvalid):
		return invalid(err.Error())
	default:
		return err
	}
}

func (s *Server) content(_ http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	all := r.URL.Query().Get("all") == "true"
	if all && (u == nil || u.Role != "moderator") {
		return nil, forbidden
	}
	return editorial.ReadCatalog(r.Context(), s.db, all)
}

func (s *Server) publish(w http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	if !matchesAccount(r, u) {
		return nil, conflict
	}
	var e editorial.Entry
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 132<<10))
	dec.DisallowUnknownFields()
	if dec.Decode(&e) != nil || dec.Decode(&struct{}{}) != io.EOF {
		return nil, invalid("Проверьте поля и размер публикации")
	}
	ctx := r.Context()
	err := s.staffTransaction(ctx, u, func(tx *sql.Tx) error {
		var err error
		e, err = editorial.Publish(ctx, tx, e, u.ID)
		return err
	})
	return e, editorialError(err)
}

func (s *Server) rollback(w http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	if !matchesAccount(r, u) {
		return nil, conflict
	}
	var req struct {
		Revision int `json:"revision"`
	}
	if err := readJSON(w, r, &req); err != nil || req.Revision < 2 || req.Revision >= 2147483647 {
		return nil, invalid("Нет предыдущей версии")
	}
	ctx := r.Context()
	var e editorial.Entry
	err := s.staffTransaction(ctx, u, func(tx *sql.Tx) error {
		var err error
		e, err = editorial.Rollback(ctx, tx, r.PathValue("kind"), r.PathValue("slug"), req.Revision, u.ID)
		return err
	})
	return e, editorialError(err)
}

func requireCover(ctx context.Context, tx *sql.Tx, cover int) error {
	if cover <= 0 || cover > 2147483647 {
		return invalid("Выберите обложку")
	}
	return editorialError(editorial.RequireImage(ctx, tx, cover, true))
}

func (s *Server) assignCover(w http.ResponseWriter, r *http.Request, u *contracts.User) (any, error) {
	if !matchesAccount(r, u) {
		return nil, conflict
	}
	var change struct {
		Cover    int `json:"cover"`
		Previous int `json:"previousCover"`
	}
	if err := readJSON(w, r, &change); err != nil {
		return nil, err
	}
	if change.Previous <= 0 || change.Previous > 2147483647 {
		return nil, invalid("Проверьте исходную обложку")
	}
	ctx, id := r.Context(), r.PathValue("id")
	err := s.staffTransaction(ctx, u, func(tx *sql.Tx) error {
		if err := requireCover(ctx, tx, change.Cover); err != nil {
			return err
		}
		var updated int
		err := tx.QueryRowContext(ctx, `UPDATE scores SET cover=$2,custom_cover=true
   WHERE id=$1 AND state='published' AND cover=$3 RETURNING cover`, id, change.Cover, change.Previous).Scan(&updated)
		if errors.Is(err, sql.ErrNoRows) {
			return conflict
		}
		if err != nil {
			return err
		}
		return history(ctx, tx, id, u.ID, "Обновлена обложка", "")
	})
	return map[string]int{"cover": change.Cover}, err
}
