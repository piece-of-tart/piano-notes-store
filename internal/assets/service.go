// Package assets manages the private originals and immutable public WebP
// derivatives in the editorial image library.
package assets

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"piano/contracts"
)

type Service struct {
	db    *sql.DB
	store contracts.Storage
}

func New(db *sql.DB, store contracts.Storage) *Service {
	return &Service{db: db, store: store}
}

type metadata struct {
	Name string `json:"name"`
	Alt  string `json:"alt"`
}

var (
	errMetadata    = errors.New("Укажите название до 160 символов и описание до 500 символов")
	errKind        = errors.New("Выберите тип изображения")
	errInUse       = errors.New("Изображение используется. Сначала замените его во всех материалах")
	errBuiltIn     = errors.New("Базовые обложки нельзя удалять")
	errConflict    = errors.New("Состояние изменилось. Обновите страницу")
	errUnavailable = errors.New("Хранилище изображений временно недоступно")
)

func validText(v string, max int) bool {
	return utf8.ValidString(v) && !strings.ContainsRune(v, 0) && utf8.RuneCountInString(v) <= max
}

func (m *metadata) validate() error {
	m.Name, m.Alt = strings.TrimSpace(m.Name), strings.TrimSpace(m.Alt)
	if m.Name == "" || !validText(m.Name, 160) || !validText(m.Alt, 500) {
		return errMetadata
	}
	return nil
}

func validKind(kind string) bool {
	switch kind {
	case "cover", "portrait", "illustration", "banner":
		return true
	}
	return false
}

// One attempt gets a unique prefix. Even a worker whose lease has expired
// cannot overwrite a newer worker's objects. Queue cleanup *before* storage
// I/O, then cancel cleanup in the transaction publishing the corresponding SQL.
func (s *Service) stage(ctx context.Context, files []object) error {
	var nonce [16]byte
	rand.Read(nonce[:])
	prefix := "assets/" + hex.EncodeToString(nonce[:]) + "/"
	for i := range files {
		files[i].key = prefix + files[i].name
		if files[i].name != "original" {
			files[i].key += ".webp"
		}
	}
	if _, err := s.db.ExecContext(ctx, `
		INSERT INTO media_cleanup(object_key,remove_after)
		SELECT unnest($1::text[]),now()+interval '1 hour'`, objectKeys(files)); err != nil {
		return err
	}
	for _, f := range files {
		if err := s.store.Put(ctx, f.key, f.data); err != nil {
			return errUnavailable
		}
	}
	return nil
}

func objectKeys(files []object) []string {
	keys := make([]string, len(files))
	for i := range files {
		keys[i] = files[i].key
	}
	return keys
}

func publish(ctx context.Context, tx *sql.Tx, id int, files []object) error {
	res, err := tx.ExecContext(ctx, `
		DELETE FROM media_cleanup WHERE object_key=ANY($1::text[]) AND remove_after>now()`, objectKeys(files))
	if err != nil {
		return err
	}
	n, err := res.RowsAffected()
	if err != nil {
		return err
	}
	if n != int64(len(files)) {
		return errConflict
	}
	for _, f := range files {
		if f.name == "original" {
			continue
		}
		if _, err := tx.ExecContext(ctx, `
			INSERT INTO media_variants(asset_id,name,object_key,checksum,size,width,height)
			VALUES ($1,$2,$3,$4,$5,$6,$7)`, id, f.name, f.key, f.checksum, len(f.data), f.width, f.height); err != nil {
			return err
		}
	}
	return nil
}

// Seed is synchronous. Existing entries, including editorial changes and
// trashed illustrations, are deliberately left alone on subsequent runs.
func (s *Service) Seed(ctx context.Context, id int, name, kind string, data []byte) error {
	if id < 1 || id >= 1000 || (id <= 36 && kind != "cover") {
		return errKind
	}
	exists, err := s.verifySeed(ctx, id)
	if err != nil || exists {
		return err
	}
	_, err = s.create(ctx, "", id, kind, metadata{Name: name}, data)
	return err
}

// Verify the published bytes against the original import. Re-encoding from
// the current package could silently change a previously cached URL.
func (s *Service) verifySeed(ctx context.Context, id int) (bool, error) {
	rows, err := s.db.QueryContext(ctx, `
		SELECT 'original', original_key, checksum FROM media_assets WHERE id=$1
		UNION ALL
		SELECT name, object_key, checksum FROM media_variants WHERE asset_id=$1`, id)
	if err != nil {
		return false, err
	}
	defer rows.Close()
	files := make([]object, 0, len(sizes)+1)
	for rows.Next() {
		var f object
		if err := rows.Scan(&f.name, &f.key, &f.checksum); err != nil {
			return false, err
		}
		files = append(files, f)
	}
	if err := rows.Err(); err != nil || len(files) == 0 {
		return false, err
	}
	if len(files) != len(sizes)+1 {
		return true, fmt.Errorf("incomplete set of variants for image %d", id)
	}
	for _, file := range files {
		data, err := s.store.Get(ctx, file.key)
		if err != nil {
			return true, fmt.Errorf("read image %d (%s): %w", id, file.name, err)
		}
		if digest(data) != file.checksum {
			return true, fmt.Errorf("checksum mismatch for image %d (%s)", id, file.name)
		}
	}
	return true, nil
}

// A moderator's role or access may change while a request uploads its files.
// Keep the account locked only during the database mutation, never during I/O.
func lockModerator(ctx context.Context, tx *sql.Tx, actor string) error {
	var id string
	err := tx.QueryRowContext(ctx, `
		SELECT id FROM users WHERE id=$1 AND role='moderator' AND NOT disabled FOR SHARE`, actor).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return errDenied
	}
	return err
}

func (s *Service) create(ctx context.Context, actor string, id int, kind string, m metadata, data []byte) (int, error) {
	if !validKind(kind) {
		return 0, errKind
	}
	if err := m.validate(); err != nil {
		return 0, err
	}
	src, err := original(data)
	if err != nil {
		return 0, err
	}
	files := []object{src}
	if id != 0 {
		variants, err := render(ctx, data)
		if err != nil {
			return 0, err
		}
		files = append(files, variants...)
	}
	if err := s.stage(ctx, files); err != nil {
		return 0, err
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	args := []any{kind, m.Name, m.Alt, files[0].key, src.checksum, len(data), src.width, src.height}
	const insert = "INSERT INTO media_assets(kind,name,alt,original_key,checksum,size,width,height"
	if id == 0 {
		if err := lockModerator(ctx, tx, actor); err != nil {
			return 0, err
		}
		err = tx.QueryRowContext(ctx, insert+`) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, args...).Scan(&id)
	} else {
		// Concurrent initial seeds can race the existence check. Only the
		// winning insert owns its staged objects, the other set expires.
		err = tx.QueryRowContext(ctx, insert+`,id,status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'ready')
			ON CONFLICT (id) DO NOTHING RETURNING id`, append(args, id)...).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			return id, nil
		}
	}
	if err != nil {
		return 0, err
	}
	if err := publish(ctx, tx, id, files); err != nil {
		return 0, err
	}
	return id, tx.Commit()
}
