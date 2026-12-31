package market

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/mail"
	"strings"
	"time"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"
	"piano/contracts"
)

const sessionName = "piano_session"
const sessionTime = 14 * 24 * time.Hour

type credentials struct {
	Name     string `json:"name"`
	Email    string `json:"email"`
	Password string `json:"password"`
}

func normalize(email string) string { return strings.ToLower(strings.TrimSpace(email)) }

var roleNames = map[string]string{
	"buyer": "Покупатель", "seller": "Продавец", "moderator": "Модератор", "admin": "Администратор",
}

func validRole(role string) bool { return roleNames[role] != "" }

// The PostgreSQL row version is only used between checking credentials and
// opening the session. It never becomes part of a cookie or API response.
type accountSnapshot struct {
	contracts.User
	version string
}

var badCredentials = failure{http.StatusUnauthorized, "Неверная почта или пароль"}

func (c *credentials) validate() error {
	c.Email = normalize(c.Email)
	addr, err := mail.ParseAddress(c.Email)
	if err != nil || len(c.Email) > 254 || c.Email != addr.Address {
		return invalid("Проверьте адрес электронной почты")
	}
	c.Name = strings.TrimSpace(c.Name)
	if c.Name == "" {
		c.Name, _, _ = strings.Cut(c.Email, "@")
	}
	if utf8.RuneCountInString(c.Name) > 100 || strings.ContainsRune(c.Name, 0) {
		return invalid("Укажите имя до 100 символов")
	}
	if utf8.RuneCountInString(c.Password) < 8 || len(c.Password) > 72 {
		return invalid("Пароль должен содержать не менее 8 символов и занимать до 72 байт")
	}
	return nil
}

// Seed is safe to repeat and never takes over a registered account.
func (s *Server) Seed(ctx context.Context, email, name, password, role string) (*contracts.User, error) {
	user, err := s.createUser(ctx, credentials{Name: name, Email: email, Password: password}, role, true)
	if err != nil {
		return nil, err
	}
	return &user.User, nil
}

func (s *Server) createUser(ctx context.Context, c credentials, role string, seed bool) (*accountSnapshot, error) {
	if !validRole(role) || role == "admin" || (!seed && role != "buyer") {
		return nil, invalid("Неизвестная роль")
	}
	if err := c.validate(); err != nil {
		return nil, err
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(c.Password), bcrypt.DefaultCost)
	if err != nil {
		return nil, err
	}
	var u accountSnapshot
	err = s.db.QueryRowContext(ctx, `
		INSERT INTO users (email,name,password_hash,role,seeded) VALUES ($1,$2,$3,$4,$5)
		ON CONFLICT (email) DO NOTHING RETURNING id,email,name,role,xmin::text`,
		c.Email, c.Name, hash, role, seed).Scan(&u.ID, &u.Email, &u.Name, &u.Role, &u.version)
	if errors.Is(err, sql.ErrNoRows) && seed {
		err = s.db.QueryRowContext(ctx, `
			SELECT id,email,name,role,password_hash FROM users WHERE email=$1 AND seeded AND role=$2`,
			c.Email, role).Scan(&u.ID, &u.Email, &u.Name, &u.Role, &hash)
		if err == nil && bcrypt.CompareHashAndPassword(hash, []byte(c.Password)) != nil {
			return nil, fmt.Errorf("demo account %q already exists with different credentials", c.Email)
		}
	}
	if errors.Is(err, sql.ErrNoRows) {
		return nil, failure{http.StatusConflict, "Этот адрес уже зарегистрирован"}
	}
	if err != nil {
		return nil, err
	}
	return &u, nil
}

// Grant is the operator's entry point for creating the first administrator.
// A role change never implicitly re-enables a disabled account.
func (s *Server) Grant(ctx context.Context, email, role string) error {
	if !validRole(role) {
		return invalid("Неизвестная роль")
	}
	var id string
	if err := s.db.QueryRowContext(ctx, "SELECT id FROM users WHERE email=$1", normalize(email)).Scan(&id); err != nil {
		return err
	}
	_, err := s.updateAccount(ctx, "", id, accountChange{Role: role})
	return err
}

func (s *Server) register(w http.ResponseWriter, r *http.Request, _ *contracts.User) (any, error) {
	var c credentials
	if err := readJSON(w, r, &c); err != nil {
		return nil, err
	}
	user, err := s.createUser(r.Context(), c, "buyer", false)
	if err != nil {
		return nil, err
	}
	return &user.User, s.startSession(w, r, user)
}

func (s *Server) login(w http.ResponseWriter, r *http.Request, _ *contracts.User) (any, error) {
	var c credentials
	if err := readJSON(w, r, &c); err != nil {
		return nil, err
	}
	if strings.ContainsRune(c.Email, 0) || len(c.Email) > 254 {
		return nil, invalid("Проверьте адрес электронной почты")
	}
	var u accountSnapshot
	var hash []byte
	err := s.db.QueryRowContext(r.Context(), `
		SELECT id,email,name,role,password_hash,xmin::text FROM users WHERE email=$1 AND NOT disabled`,
		normalize(c.Email)).Scan(&u.ID, &u.Email, &u.Name, &u.Role, &hash, &u.version)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	if errors.Is(err, sql.ErrNoRows) {
		// Compare against a valid cost-10 hash for missing users as well.
		hash = []byte("$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy")
	}
	if bcrypt.CompareHashAndPassword(hash, []byte(c.Password)) != nil || err != nil || len(c.Password) > 72 {
		return nil, badCredentials
	}
	return &u.User, s.startSession(w, r, &u)
}

func sessionCookie(r *http.Request, token string, maxAge int) *http.Cookie {
	return &http.Cookie{Name: sessionName, Value: token, Path: "/", HttpOnly: true,
		Secure:   r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https",
		SameSite: http.SameSiteLaxMode, MaxAge: maxAge}
}

func (s *Server) startSession(w http.ResponseWriter, r *http.Request, user *accountSnapshot) error {
	token := randomID()
	hash := sha256.Sum256([]byte(token))
	ctx := r.Context()
	err := transaction(ctx, s.db, func(tx *sql.Tx) error {
		// Avoid holding a connection while bcrypt runs. If a grant or block
		// committed meanwhile, refuse the stale login. Later changes must wait
		// for this insert and revoke its session in their own transaction.
		var current string
		err := tx.QueryRowContext(ctx, "SELECT xmin::text FROM users WHERE id=$1 AND NOT disabled FOR SHARE", user.ID).Scan(&current)
		if errors.Is(err, sql.ErrNoRows) || (err == nil && current != user.version) {
			return badCredentials
		}
		if err != nil {
			return err
		}
		if err := removeSession(ctx, tx, r); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, "DELETE FROM sessions WHERE expires_at<=now()"); err != nil {
			return err
		}
		_, err = tx.ExecContext(ctx, "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ($1,$2,now()+$3*interval '1 second')",
			hash[:], user.ID, sessionTime.Seconds())
		return err
	})
	if err == nil {
		http.SetCookie(w, sessionCookie(r, token, int(sessionTime.Seconds())))
	}
	return err
}

func removeSession(ctx context.Context, tx *sql.Tx, r *http.Request) error {
	if ck, err := r.Cookie(sessionName); err == nil {
		hash := sha256.Sum256([]byte(ck.Value))
		_, err = tx.ExecContext(ctx, "DELETE FROM sessions WHERE token_hash=$1", hash[:])
		return err
	}
	return nil
}

func (s *Server) logout(w http.ResponseWriter, r *http.Request, _ *contracts.User) (any, error) {
	err := transaction(r.Context(), s.db, func(tx *sql.Tx) error { return removeSession(r.Context(), tx, r) })
	if err == nil {
		http.SetCookie(w, sessionCookie(r, "", -1))
	}
	return nil, err
}

func (s *Server) lookupSession(r *http.Request) (*contracts.User, error) {
	ck, err := r.Cookie(sessionName)
	if err != nil || ck.Value == "" {
		return nil, nil
	}
	hash := sha256.Sum256([]byte(ck.Value))
	var u contracts.User
	err = s.db.QueryRowContext(r.Context(), `
		SELECT u.id,u.email,u.name,u.role FROM users u JOIN sessions s ON s.user_id=u.id
		WHERE s.token_hash=$1 AND s.expires_at>now() AND NOT u.disabled`, hash[:]).Scan(&u.ID, &u.Email, &u.Name, &u.Role)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &u, nil
}

func (s *Server) Current(r *http.Request) *contracts.User {
	u, err := s.lookupSession(r)
	if err != nil {
		slog.Error("lookup session", "err", err)
	}
	return u
}

// Body parsing and object storage can outlive a role change. Recheck the
// authority captured by the router once the transaction starts and hold it
// until commit, without locking accounts during the upload.
func lockRole(ctx context.Context, tx *sql.Tx, id, role string) error {
	var active string
	err := tx.QueryRowContext(ctx, `
		SELECT id FROM users WHERE id=$1 AND role=$2 AND NOT disabled FOR SHARE`, id, role).Scan(&active)
	if errors.Is(err, sql.ErrNoRows) {
		return forbidden
	}
	return err
}

func (s *Server) staffTransaction(ctx context.Context, actor *contracts.User, run func(*sql.Tx) error) error {
	return transaction(ctx, s.db, func(tx *sql.Tx) error {
		if err := lockRole(ctx, tx, actor.ID, actor.Role); err != nil {
			return err
		}
		return run(tx)
	})
}
