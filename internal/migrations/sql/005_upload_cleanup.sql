-- Reserve the generated prefix before either file is written. Publication
-- cancels the reservation inside the transaction that points scores at it.
CREATE TABLE IF NOT EXISTS upload_cleanup (
    prefix text PRIMARY KEY CHECK (prefix ~ '^uploads/[0-9a-f]{48}$'),
    remove_after timestamptz NOT NULL DEFAULT (now() + interval '1 hour'),
    lease uuid
);
CREATE INDEX IF NOT EXISTS upload_cleanup_due ON upload_cleanup (remove_after);
CREATE INDEX IF NOT EXISTS scores_prefix ON scores (prefix);
