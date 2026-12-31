package market

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"sync/atomic"
	"unicode/utf8"

	"piano/contracts"
	"piano/internal/httpguard"
)

type failure struct {
	code    int
	message string
}

func (f failure) Error() string { return f.message }

func invalid(msg string) error { return failure{http.StatusBadRequest, msg} }

var (
	loginRequired = failure{http.StatusUnauthorized, "Войдите в аккаунт"}
	forbidden     = failure{http.StatusForbidden, "Недостаточно прав"}
	missing       = failure{http.StatusNotFound, "Запись не найдена"}
	conflict      = failure{http.StatusConflict, "Состояние изменилось. Обновите страницу"}
)

func readJSON(w http.ResponseWriter, r *http.Request, dest any) error {
	reader := json.NewDecoder(http.MaxBytesReader(w, r.Body, 32<<10))
	reader.DisallowUnknownFields()
	if reader.Decode(dest) != nil || reader.Decode(&struct{}{}) != io.EOF {
		return invalid("Проверьте поля запроса")
	}
	return nil
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(body); err != nil {
		slog.Warn("write response", "err", err)
	}
}

// Browser cookies must never authorize cross-origin mutations. In particular,
// a seller upload uses a multipart form and does not trigger a CORS preflight.
func randomID() string {
	var buf [24]byte
	rand.Read(buf[:])
	return hex.EncodeToString(buf[:])
}

func writeError(w http.ResponseWriter, r *http.Request, err error) {
	var f failure
	if errors.Is(err, sql.ErrNoRows) {
		f = missing
	} else if !errors.As(err, &f) {
		slog.Error("market API", "route", r.Pattern, "err", err)
		f = failure{http.StatusInternalServerError, "Ошибка сервера. Повторите попытку позже"}
	}
	writeJSON(w, f.code, map[string]string{"error": f.message})
}

type Server struct {
	db            *sql.DB
	store         contracts.Storage
	provider      testProvider
	paymentErrors atomic.Int64
}

// New enables the local checkout simulator only with an explicit test secret.
// The API signing key for private downloads is configured separately.
func New(db *sql.DB, store contracts.Storage, simulationSecret string) *Server {
	return &Server{db: db, store: store, provider: testProvider{key: []byte(simulationSecret)}}
}

func (s *Server) SimulationEnabled() bool {
	return len(s.provider.key) != 0
}

type endpoint func(http.ResponseWriter, *http.Request, *contracts.User) (any, error)

func (s *Server) Routes(mux *http.ServeMux, compare reconcileRegister) {
	register := func(pattern, role string, fn endpoint) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			if strings.ContainsRune(r.URL.Path, 0) || !utf8.ValidString(r.URL.Path) {
				writeError(w, r, missing)
				return
			}
			if r.Method == http.MethodPost && !httpguard.SameOrigin(r) {
				writeError(w, r, forbidden)
				return
			}
			user, err := s.lookupSession(r)
			switch {
			case err != nil:
				writeError(w, r, err)
			case role != "" && user == nil:
				writeError(w, r, loginRequired)
			case role != "" && role != "user" && user.Role != role:
				writeError(w, r, forbidden)
			case role == "admin" && (!matchesAccount(r, user) || (r.Method == http.MethodPost && r.Header.Get("X-Piano-Account") == "")):
				writeError(w, r, conflict)
			default:
				value, err := fn(w, r, user)
				if err != nil {
					writeError(w, r, err)
					return
				}
				writeJSON(w, http.StatusOK, value)
			}
		})
	}
	register("GET /api/admin/sales", "admin", s.adminSales)
	register("POST /api/admin/sales", "admin", s.adminSales)
	register("GET /api/admin/events", "admin", s.adminEvents)
	register("POST /api/admin/reconcile", "admin", s.adminReconcile(compare))
	register("GET /api/admin/users", "admin", s.adminUsers)
	register("POST /api/admin/users/{id}", "admin", s.adminUpdateUser)
	register("GET /api/admin/orders", "admin", s.adminOrders)
	register("POST /api/admin/orders/{id}/cancel", "admin", s.adminCancelOrder)
	register("GET /api/admin/analytics", "admin", s.adminAnalytics)
	register("GET /api/editorial", "", s.content)
	register("POST /api/editorial", "moderator", s.publish)
	register("POST /api/editorial/{kind}/{slug}/rollback", "moderator", s.rollback)
	register("POST /api/editorial/scores/{id}", "moderator", s.assignCover)
	register("POST /api/register", "", s.register)
	register("POST /api/login", "", s.login)
	register("POST /api/logout", "", s.logout)
	register("GET /api/me", "", func(_ http.ResponseWriter, _ *http.Request, u *contracts.User) (any, error) { return u, nil })
	register("GET /api/scores", "", s.catalog)
	register("GET /api/scores/{id}", "", s.score)
	register("GET /api/scores/{id}/reviews", "", s.reviews)
	register("POST /api/scores/{id}/reviews", "user", s.reviews)
	register("GET /api/scores/{id}/corrections", "user", s.editionCorrections)
	register("POST /api/scores/{id}/corrections", "user", s.editionCorrections)
	register("GET /api/corrections", "user", s.correctionQueue)
	register("POST /api/corrections/{id}", "moderator", s.decideCorrection)
	register("POST /api/scores", "seller", s.upload)
	register("POST /api/scores/{id}/{action}", "user", s.transition)
	register("GET /api/studio", "seller", s.studio)
	register("GET /api/moderation", "moderator", s.moderation)
	register("GET /api/library", "user", s.library)
	register("GET /api/favorites", "user", s.favorites)
	register("POST /api/favorites", "user", s.favorites)
	register("GET /api/requests", "user", s.pieceRequests)
	register("POST /api/requests", "user", s.pieceRequests)
	register("GET /api/requests/matches", "user", s.requestMatches)
	register("GET /api/requests/summary", "moderator", s.requestSummary)
	register("GET /api/sales", "seller", s.sales)
	register("GET /api/orders", "user", s.orders)
	register("POST /api/orders", "user", s.createOrder)
	register("GET /api/orders/{id}", "user", s.getOrder)
	if s.SimulationEnabled() {
		register("POST /api/orders/{id}/simulate", "user", s.simulate)
		mux.HandleFunc("POST /api/payments/webhook", s.webhook)
	}
}

func (s *Server) Metrics(ctx context.Context) (queued, paymentErrors int, err error) {
	err = s.db.QueryRowContext(ctx, "SELECT count(*) FROM scores WHERE state='processing'").Scan(&queued)
	return queued, int(s.paymentErrors.Load()), err
}
