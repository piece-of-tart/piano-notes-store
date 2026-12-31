package assets

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"piano/contracts"
	"piano/internal/httpguard"
)

var (
	errDenied  = errors.New("Недостаточно прав")
	errLogin   = errors.New("Войдите в аккаунт")
	errRequest = errors.New("Проверьте поля запроса")
	errSize    = errors.New("Размер изображения превышает 12 МиБ")
)

func writeError(w http.ResponseWriter, err error) {
	code, msg := http.StatusBadRequest, err.Error()
	switch err {
	case errRequest, errMetadata, errKind, errImage:
	case errDenied:
		code = http.StatusForbidden
	case errLogin:
		code = http.StatusUnauthorized
	case errSize:
		code = http.StatusRequestEntityTooLarge
	case errInUse, errBuiltIn, errConflict:
		code = http.StatusConflict
	case errUnavailable:
		code = http.StatusServiceUnavailable
	case sql.ErrNoRows:
		code, msg = http.StatusNotFound, "Изображение не найдено"
	default:
		slog.Error("asset library", "err", err)
		code, msg = http.StatusInternalServerError, "Ошибка сервера. Повторите попытку позже"
	}
	writeJSON(w, code, map[string]string{"error": msg})
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "private, no-store")
	w.WriteHeader(code)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		slog.Warn("write asset response", "err", err)
	}
}

type endpoint func(http.ResponseWriter, *http.Request, string) (any, error)

func (s *Service) Routes(mux *http.ServeMux, current func(*http.Request) *contracts.User) {
	register := func(pattern string, seller bool, code int, fn endpoint) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			if r.Method == http.MethodPost && !httpguard.SameOrigin(r) {
				writeError(w, errDenied)
				return
			}
			u := current(r)
			switch {
			case u == nil:
				writeError(w, errLogin)
			case u.Role != "moderator" && !(seller && u.Role == "seller"):
				writeError(w, errDenied)
			case r.Header.Get("X-Piano-Account") != "" && r.Header.Get("X-Piano-Account") != u.ID:
				writeError(w, errConflict)
			default:
				result, err := fn(w, r, u.ID)
				if err != nil {
					writeError(w, err)
					return
				}
				writeJSON(w, code, result)
			}
		})
	}
	register("GET /api/assets", false, http.StatusOK, func(_ http.ResponseWriter, r *http.Request, _ string) (any, error) {
		q, err := parseFilter(r.URL.Query())
		if err != nil {
			return nil, err
		}
		return s.list(r.Context(), q)
	})
	register("GET /api/assets/covers", true, http.StatusOK, func(_ http.ResponseWriter, r *http.Request, _ string) (any, error) {
		return s.covers(r.Context())
	})
	register("GET /api/assets/{id}", false, http.StatusOK, func(_ http.ResponseWriter, r *http.Request, _ string) (any, error) {
		id, err := pathID(r)
		if err != nil {
			return nil, err
		}
		return s.get(r.Context(), id)
	})
	register("POST /api/assets", false, http.StatusAccepted, s.upload)
	register("POST /api/assets/{id}/{action}", false, http.StatusOK, s.update)
	mux.HandleFunc("GET /media/images/{id}/{variant}", s.image)
	mux.HandleFunc("GET /media/images/", http.NotFound)
}

func pathID(r *http.Request) (int, error) {
	v := r.PathValue("id")
	id, err := strconv.ParseInt(v, 10, 32)
	if err != nil || id < 1 || strconv.FormatInt(id, 10) != v {
		return 0, sql.ErrNoRows
	}
	return int(id), nil
}

func parseFilter(p url.Values) (filter, error) {
	f := filter{kind: p.Get("kind"), status: p.Get("status"), query: strings.TrimSpace(p.Get("q")), limit: 50}
	for _, values := range p {
		if len(values) != 1 {
			return filter{}, errRequest
		}
	}
	if f.kind != "" && !validKind(f.kind) {
		return filter{}, errKind
	}
	if !validText(f.query, 160) {
		return filter{}, errRequest
	}
	switch f.status {
	case "", "pending", "processing", "ready", "failed":
	default:
		return filter{}, errRequest
	}
	if p.Has("deleted") {
		if p.Get("deleted") != "true" && p.Get("deleted") != "false" {
			return filter{}, errRequest
		}
		f.deleted = p.Get("deleted") == "true"
	}
	if p.Has("limit") {
		limit, err := strconv.Atoi(p.Get("limit"))
		if err != nil || limit < 1 || limit > 100 {
			return filter{}, errRequest
		}
		f.limit = limit
	}
	if p.Has("offset") {
		offset, err := strconv.ParseInt(p.Get("offset"), 10, 32)
		if err != nil || offset < 0 {
			return filter{}, errRequest
		}
		f.offset = int(offset)
	}
	return f, nil
}

func (s *Service) upload(w http.ResponseWriter, r *http.Request, actor string) (any, error) {
	r.Body = http.MaxBytesReader(w, r.Body, maxFile+(64<<10))
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		var limit *http.MaxBytesError
		if errors.As(err, &limit) {
			return nil, errSize
		}
		return nil, errRequest
	}
	form := r.MultipartForm
	defer form.RemoveAll()
	for key, values := range form.Value {
		if len(values) != 1 || (key != "kind" && key != "name" && key != "alt") {
			return nil, errRequest
		}
	}
	files := form.File["file"]
	if len(form.File) != 1 || len(files) != 1 || files[0].Size == 0 {
		return nil, errImage
	}
	if files[0].Size > maxFile {
		return nil, errSize
	}
	file, err := files[0].Open()
	if err != nil {
		return nil, err
	}
	defer file.Close()
	data, err := io.ReadAll(file)
	if err != nil {
		return nil, err
	}
	m := metadata{Name: r.PostForm.Get("name"), Alt: r.PostForm.Get("alt")}
	id, err := s.create(r.Context(), actor, 0, r.PostForm.Get("kind"), m, data)
	if err != nil {
		return nil, err
	}
	return s.get(r.Context(), id)
}

func (s *Service) update(w http.ResponseWriter, r *http.Request, actor string) (any, error) {
	id, err := pathID(r)
	if err != nil {
		return nil, err
	}
	action := r.PathValue("action")
	var m metadata
	if action == "edit" {
		var input struct{ Name, Alt *string }
		dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 8<<10))
		dec.DisallowUnknownFields()
		if dec.Decode(&input) != nil || dec.Decode(&struct{}{}) != io.EOF || input.Name == nil || input.Alt == nil {
			return nil, errRequest
		}
		m = metadata{Name: *input.Name, Alt: *input.Alt}
	}
	return s.change(r.Context(), actor, id, action, m)
}

func (s *Service) image(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("X-Content-Type-Options", "nosniff")
	id, err := pathID(r)
	if err != nil {
		writeError(w, err)
		return
	}
	name := r.PathValue("variant")
	switch name {
	case "thumbnail", "small", "medium", "large":
	default:
		writeError(w, sql.ErrNoRows)
		return
	}
	var key, checksum string
	var width, height int
	err = s.db.QueryRowContext(r.Context(), `
		SELECT v.object_key,v.checksum,v.width,v.height
		FROM media_variants v JOIN media_assets a ON a.id=v.asset_id
		WHERE a.id=$1 AND v.name=$2 AND a.status='ready' AND a.deleted_at IS NULL`, id, name).Scan(&key, &checksum, &width, &height)
	if err != nil {
		writeError(w, err)
		return
	}
	data, err := s.store.Get(r.Context(), key)
	x, y := webpDimensions(data)
	if err != nil || x != width || y != height || digest(data) != checksum {
		writeError(w, errUnavailable)
		return
	}
	w.Header().Set("Content-Type", "image/webp")
	w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	w.Header().Set("ETag", strconv.Quote(checksum))
	http.ServeContent(w, r, "image.webp", time.Time{}, bytes.NewReader(data))
}
