package market

import (
	"context"
	"database/sql"
	"net/http"
	"time"

	"piano/contracts"
)

type adminEvent struct {
	ID        string    `json:"id"`
	Actor     string    `json:"actor"`
	Action    string    `json:"action"`
	Target    string    `json:"target"`
	Detail    string    `json:"detail"`
	CreatedAt time.Time `json:"createdAt"`
}

func recordAdminEvent(ctx context.Context, tx *sql.Tx, actorID, action, target, detail string) error {
	_, err := tx.ExecContext(ctx, `
		INSERT INTO admin_events(actor_id,action,target,detail) VALUES(NULLIF($1,''),$2,$3,$4)`,
		actorID, action, target, detail)
	return err
}

func readAdminEvent(row scanner) (adminEvent, error) {
	var event adminEvent
	err := row.Scan(&event.ID, &event.Actor, &event.Action, &event.Target, &event.Detail, &event.CreatedAt)
	event.CreatedAt = event.CreatedAt.UTC()
	return event, err
}

func (s *Server) adminEvents(_ http.ResponseWriter, r *http.Request, _ *contracts.User) (any, error) {
	_, page, err := adminPage(r)
	if err != nil {
		return nil, err
	}
	return readAdminPage(r.Context(), s.db, page, "SELECT count(*) FROM admin_events", `
		SELECT e.id::text,COALESCE(u.email,'CLI'),e.action,e.target,e.detail,e.created_at
		FROM admin_events e LEFT JOIN users u ON e.actor_id=u.id
		ORDER BY e.created_at DESC,e.id DESC LIMIT $1 OFFSET $2`, readAdminEvent)
}
