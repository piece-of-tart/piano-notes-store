package market

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"strings"

	"piano/contracts"
)

type adminUser struct {
	contracts.User
	Disabled bool `json:"disabled"`
	Seeded   bool `json:"seeded"`
}

const adminUserSelect = "SELECT id,email,name,role,disabled,seeded FROM users"

func readAdminUser(row scanner) (adminUser, error) {
	var u adminUser
	err := row.Scan(&u.ID, &u.Email, &u.Name, &u.Role, &u.Disabled, &u.Seeded)
	return u, err
}

func (s *Server) adminUsers(_ http.ResponseWriter, r *http.Request, _ *contracts.User) (any, error) {
	q, page, err := adminPage(r)
	if err != nil {
		return nil, err
	}
	params := r.URL.Query()
	role := params.Get("role")
	if len(params["role"]) > 1 || (role != "" && !validRole(role)) {
		return nil, invalid("Укажите одну роль из списка")
	}
	const filter = ` WHERE ($1::text='' OR role=$1)
		AND ($2::text='' OR strpos(lower(email),lower($2))>0 OR strpos(lower(name),lower($2))>0 OR id=$2)`
	return readAdminPage(r.Context(), s.db, page, "SELECT count(*) FROM users"+filter,
		adminUserSelect+filter+" ORDER BY email LIMIT $3 OFFSET $4", readAdminUser, role, q)
}

type accountChange struct {
	Role             string `json:"role"`
	Disabled         *bool  `json:"disabled"`
	PreviousRole     string `json:"previousRole"`
	PreviousDisabled *bool  `json:"previousDisabled"`
}

func (s *Server) adminUpdateUser(w http.ResponseWriter, r *http.Request, actor *contracts.User) (any, error) {
	var change accountChange
	if err := readJSON(w, r, &change); err != nil {
		return nil, err
	}
	if actor == nil || actor.ID == "" {
		return nil, forbidden
	}
	return s.updateAccount(r.Context(), actor.ID, r.PathValue("id"), change)
}

// Both grant and the admin UI enter this same critical section. Acquire it
// before any user locks so two administrators cannot deadlock when changing
// each other or both succeed in removing the last active administrator.
func (s *Server) updateAccount(ctx context.Context, actorID, target string, change accountChange) (adminUser, error) {
	var result adminUser
	if actorID != "" {
		if !validRole(change.Role) || !validRole(change.PreviousRole) || change.Disabled == nil || change.PreviousDisabled == nil {
			return result, invalid("Укажите текущую и новую роль и состояние аккаунта")
		}
		if actorID == target {
			return result, failure{http.StatusForbidden, "Нельзя менять доступ к собственному аккаунту"}
		}
	}
	err := transaction(ctx, s.db, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, "SELECT pg_advisory_xact_lock(73510434)"); err != nil {
			return err
		}
		if actorID != "" {
			if err := lockRole(ctx, tx, actorID, "admin"); err != nil {
				return err
			}
		}
		current, err := readAdminUser(tx.QueryRowContext(ctx, adminUserSelect+" WHERE id=$1 FOR UPDATE", target))
		if err != nil {
			return err
		}
		if current.Seeded {
			return failure{http.StatusForbidden, "Доступ к учётной записи демо-аккаунта менять нельзя"}
		}
		if actorID != "" && (current.Role != change.PreviousRole || current.Disabled != *change.PreviousDisabled) {
			return conflict
		}
		result = current
		result.Role = change.Role
		if change.Disabled != nil {
			result.Disabled = *change.Disabled
		}
		if result == current {
			return nil
		}
		if current.Role == "admin" && !current.Disabled {
			var another bool
			if err := tx.QueryRowContext(ctx, `
				SELECT EXISTS(SELECT FROM users WHERE id<>$1 AND role='admin' AND NOT disabled)`, target).Scan(&another); err != nil {
				return err
			}
			if !another {
				return failure{http.StatusConflict, "Нужен хотя бы один активный администратор"}
			}
		}
		if _, err := tx.ExecContext(ctx, "UPDATE users SET role=$2,disabled=$3 WHERE id=$1", target, result.Role, result.Disabled); err != nil {
			return err
		}
		if _, err := tx.ExecContext(ctx, "DELETE FROM sessions WHERE user_id=$1", target); err != nil {
			return err
		}
		return recordAdminEvent(ctx, tx, actorID, "account.update", target, accountDetail(current, result))
	})
	return result, err
}

func accountDetail(before, after adminUser) string {
	var changes []string
	if before.Role != after.Role {
		changes = append(changes, fmt.Sprintf("Роль «%s» изменена на «%s».", roleNames[before.Role], roleNames[after.Role]))
	}
	if before.Disabled != after.Disabled {
		if after.Disabled {
			changes = append(changes, "Вход заблокирован.")
		} else {
			changes = append(changes, "Вход разрешён.")
		}
	}
	return strings.Join(changes, " ")
}
