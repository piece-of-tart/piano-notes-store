-- Existing identities, roles and sessions stay valid. A demo identity can
-- never become an administrator or be disabled by an operator.
ALTER TABLE users ADD COLUMN IF NOT EXISTS disabled boolean NOT NULL DEFAULT false;
ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check,
    ADD CONSTRAINT users_role_check CHECK (
        role IN ('buyer','seller','moderator','admin')
        AND (NOT seeded OR (role <> 'admin' AND NOT disabled))
    );
CREATE INDEX IF NOT EXISTS users_by_role ON users(role,email);
CREATE INDEX IF NOT EXISTS sessions_by_user ON sessions(user_id);

CREATE TABLE IF NOT EXISTS admin_events (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    actor_id text REFERENCES users(id),
    action text NOT NULL,
    target text NOT NULL,
    detail text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT statement_timestamp()
);
CREATE INDEX IF NOT EXISTS admin_events_recent ON admin_events(created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS admin_events_actor ON admin_events(actor_id,id DESC);
CREATE INDEX IF NOT EXISTS admin_events_target ON admin_events(target,id DESC);

CREATE INDEX IF NOT EXISTS orders_recent ON orders(created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS purchases_by_date ON purchases(purchased_at);

-- The previous API can run during a rollout or rollback. Its login query
-- predates disabled, so enforce this check even for its direct INSERT.
-- FOR SHARE serializes with the account change and session revocation.
CREATE OR REPLACE FUNCTION check_session_account() RETURNS trigger
LANGUAGE plpgsql SET search_path FROM CURRENT AS $$
BEGIN
    PERFORM 1 FROM users WHERE id=NEW.user_id AND NOT disabled FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'inactive account' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
END;
$$;
CREATE OR REPLACE TRIGGER check_session_account
    BEFORE INSERT ON sessions FOR EACH ROW EXECUTE FUNCTION check_session_account();
