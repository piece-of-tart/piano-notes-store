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

func validRole(role string) bool { return role == "seller" || role == "moderator" || role == "buyer" }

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
	return s.createUser(ctx, credentials{Name: name, Email: email, Password: password}, role, true)
}

func (s *Server) createUser(ctx context.Context, c credentials, role string, seed bool) (*contracts.User, error) {
	if !validRole(role) {
		return nil, invalid("Неизвестная роль")
	}
	if err := c.validate(); err != nil {
		return nil, err
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(c.Password), bcrypt.DefaultCost)
	if err != nil {
		return nil, err
	}
	var u contracts.User
	err = s.db.QueryRowContext(ctx, `
		INSERT INTO users (email,name,password_hash,role,seeded) VALUES ($1,$2,$3,$4,$5)
		ON CONFLICT (email) DO NOTHING RETURNING id,email,name,role`,
		c.Email, c.Name, hash, role, seed).Scan(&u.ID, &u.Email, &u.Name, &u.Role)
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

// Grant is deliberately a CLI operation. Require a fresh login after any change.
func (s *Server) Grant(ctx context.Context, email, role string) error {
	if !validRole(role) {
		return invalid("Неизвестная роль")
	}
	return transaction(ctx, s.db, func(tx *sql.Tx) error {
		var id, currentRole string
		var seeded bool
		if err := tx.QueryRowContext(ctx, "SELECT id,role,seeded FROM users WHERE email=$1 FOR UPDATE", normalize(email)).Scan(&id, &currentRole, &seeded); err != nil {
			return err
		}
		if currentRole == role {
			return nil
		}
		if seeded {
			return invalid("Роль демо-аккаунта менять нельзя. Зарегистрируйте отдельный аккаунт для назначения роли")
		}
		if _, err := tx.ExecContext(ctx, "UPDATE users SET role=$1 WHERE id=$2", role, id); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, "DELETE FROM sessions WHERE user_id=$1", id)
		return err
	})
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
	return user, s.startSession(w, r, user.ID)
}

func (s *Server) login(w http.ResponseWriter, r *http.Request, _ *contracts.User) (any, error) {
	var c credentials
	if err := readJSON(w, r, &c); err != nil {
		return nil, err
	}
	if strings.ContainsRune(c.Email, 0) || len(c.Email) > 254 {
		return nil, invalid("Проверьте адрес электронной почты")
	}
	var u contracts.User
	var hash []byte
	err := s.db.QueryRowContext(r.Context(), "SELECT id,email,name,role,password_hash FROM users WHERE email=$1",
		normalize(c.Email)).Scan(&u.ID, &u.Email, &u.Name, &u.Role, &hash)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	if errors.Is(err, sql.ErrNoRows) {
		// Compare against a valid cost-10 hash for missing users as well.
		hash = []byte("$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy")
	}
	if bcrypt.CompareHashAndPassword(hash, []byte(c.Password)) != nil || err != nil || len(c.Password) > 72 {
		return nil, failure{http.StatusUnauthorized, "Неверная почта или пароль"}
	}
	return &u, s.startSession(w, r, u.ID)
}

func sessionCookie(r *http.Request, token string, maxAge int) *http.Cookie {
	return &http.Cookie{Name: sessionName, Value: token, Path: "/", HttpOnly: true,
		Secure:   r.TLS != nil || r.Header.Get("X-Forwarded-Proto") == "https",
		SameSite: http.SameSiteLaxMode, MaxAge: maxAge}
}

func (s *Server) startSession(w http.ResponseWriter, r *http.Request, userID string) error {
	token := randomID()
	hash := sha256.Sum256([]byte(token))
	ctx := r.Context()
	err := transaction(ctx, s.db, func(tx *sql.Tx) error {
		if err := removeSession(ctx, tx, r); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, "DELETE FROM sessions WHERE expires_at<=now()"); err != nil {
			return err
		}
		_, err := tx.ExecContext(ctx, "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ($1,$2,now()+$3*interval '1 second')",
			hash[:], userID, sessionTime.Seconds())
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
		WHERE s.token_hash=$1 AND s.expires_at>now()`, hash[:]).Scan(&u.ID, &u.Email, &u.Name, &u.Role)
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
