package main

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"piano/internal/platform"
	"strconv"
	"strings"
	"time"
)

func jsonResponse(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}
func problem(w http.ResponseWriter, status int, reason string) {
	jsonResponse(w, status, map[string]string{"error": reason})
}

func (a *app) sign(user, id, format, exp string) string {
	mac := hmac.New(sha256.New, []byte(a.secret))
	mac.Write([]byte(strings.Join([]string{"download", user, id, format, exp}, ":")))
	return hex.EncodeToString(mac.Sum(nil))
}

func (a *app) media(w http.ResponseWriter, r *http.Request) {
	id, format := r.PathValue("id"), r.PathValue("format")
	u := a.server.Current(r)
	prefix, full, err := a.server.Access(r.Context(), u, id)
	preview := format == "preview.png" || format == "preview.json"
	if err != nil || (!preview && !full) {
		problem(w, 403, "Нет доступа к этому изданию")
		return
	}
	file, contentType := format, "application/json"
	switch format {
	case "pdf", "midi":
		// Access checks publication and entitlement again on every download.
		// Only published free scores can reach this branch without a session.
		userID := ""
		if u != nil {
			userID = u.ID
		}
		if strings.HasPrefix(r.URL.Path, "/api/media/") {
			exp := strconv.FormatInt(time.Now().Add(2*time.Minute).Unix(), 10)
			path := fmt.Sprintf("/api/download/%s/%s?exp=%s&sig=%s", id, format, exp, a.sign(userID, id, format, exp))
			jsonResponse(w, 200, map[string]string{"url": path})
			return
		}
		exp := r.URL.Query().Get("exp")
		deadline, _ := strconv.ParseInt(exp, 10, 64)
		valid := hmac.Equal([]byte(r.URL.Query().Get("sig")), []byte(a.sign(userID, id, format, exp)))
		if deadline <= time.Now().Unix() || !valid {
			problem(w, 403, "Запросите новую ссылку в карточке нот")
			return
		}
		file = "score.pdf"
		if format == "midi" {
			file = "score.mid"
		}
		contentType = "application/octet-stream"
		w.Header().Set("Content-Disposition", "attachment; filename=pianoforma-"+id+"-"+file)
	case "preview.png":
		contentType = "image/png"
	case "preview.json", "full.json":
	default:
		problem(w, 404, "Неизвестный формат")
		return
	}
	data, err := a.store.Get(r.Context(), prefix+"/"+file)
	if err != nil {
		problem(w, 503, "Не удалось получить файл")
		return
	}
	w.Header().Set("Content-Type", contentType)
	w.Write(data)
}

func (a *app) routes() http.Handler {
	mux := http.NewServeMux()
	a.server.Routes(mux)
	mux.HandleFunc("GET /api/media/{id}/{format}", a.media)
	mux.HandleFunc("GET /api/download/{id}/{format}", func(w http.ResponseWriter, r *http.Request) {
		format := r.PathValue("format")
		if format != "pdf" && format != "midi" {
			problem(w, 404, "Неизвестный формат")
			return
		}
		a.media(w, r)
	})
	mux.HandleFunc("GET /ready", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		if a.db.PingContext(ctx) != nil || !a.store.Ready(ctx) {
			problem(w, 503, "Сервисы недоступны")
			return
		}
		jsonResponse(w, 200, map[string]bool{"ok": true})
	})
	mux.HandleFunc("GET /api/sales-status", a.salesStatus)
	mux.HandleFunc("GET /metrics", a.metrics)
	root := platform.Env("WEB_ROOT", "web/dist")
	fs := http.FileServer(http.Dir(root))
	mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/api/") {
			problem(w, 404, "Нет такого запроса")
			return
		}
		if filepath.Ext(r.URL.Path) == "" {
			r.URL.Path = "/"
		}
		if strings.HasPrefix(r.URL.Path, "/assets/") || strings.HasPrefix(r.URL.Path, "/piano/c5-v1/") {
			w.Header().Set("Cache-Control", "public,max-age=31536000,immutable")
		}
		if _, err := os.Stat(root); err != nil {
			http.Error(w, "Build web UI first", 503)
			return
		}
		fs.ServeHTTP(w, r)
	})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "same-origin")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'")
		if strings.HasPrefix(r.URL.Path, "/api/") {
			w.Header().Set("Cache-Control", "private, no-store")
		}
		mux.ServeHTTP(w, r)
	})
}
