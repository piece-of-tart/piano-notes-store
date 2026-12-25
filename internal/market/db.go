package market

import (
	"context"
	"database/sql"
	"errors"
)

// Serialize writes for one account. A block can commit after the initial
// session lookup, so recheck the account while taking the row lock.
func lockActiveUser(ctx context.Context, tx *sql.Tx, userID string) error {
	var id string
	err := tx.QueryRowContext(ctx, `
		SELECT id FROM users WHERE id=$1 AND NOT disabled FOR NO KEY UPDATE`, userID).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return loginRequired
	}
	return err
}

func transaction(ctx context.Context, db *sql.DB, run func(*sql.Tx) error) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err := run(tx); err != nil {
		return err
	}
	return tx.Commit()
}
