CREATE TABLE IF NOT EXISTS users (
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    email text NOT NULL UNIQUE,
    name text NOT NULL,
    password_hash bytea NOT NULL,
    role text NOT NULL CHECK (role IN ('buyer','seller','moderator')),
    seeded boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash bytea PRIMARY KEY,
    user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS session_expiry ON sessions(expires_at);

-- A work is the stable identity. Orders always reference an immutable edition.
CREATE TABLE IF NOT EXISTS works (
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    seller_id text NOT NULL REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS seller_works ON works(seller_id);
-- Each arrangement keeps its own edition history, orders and access rights.
-- Only the discovery view groups these works under one title.
ALTER TABLE works ADD COLUMN IF NOT EXISTS arrangement_of text REFERENCES works(id) CHECK (arrangement_of <> id);
CREATE INDEX IF NOT EXISTS arrangement_family ON works ((COALESCE(arrangement_of,id)));

CREATE TABLE IF NOT EXISTS scores (
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    work_id text NOT NULL REFERENCES works(id),
    title text NOT NULL,
    composer text NOT NULL,
    arranger text NOT NULL,
    level int NOT NULL CHECK (level BETWEEN 1 AND 3),
    price int NOT NULL,
    cover int NOT NULL,
    rights_at timestamptz NOT NULL DEFAULT now(),
    created_at timestamptz NOT NULL DEFAULT now(),
    published_at timestamptz,
    state text NOT NULL CHECK (state IN ('draft','processing','ready','in_review','published','unlisted')),
    reason text NOT NULL DEFAULT '',
    prefix text NOT NULL DEFAULT '',
    pages int NOT NULL DEFAULT 0,
    duration_ms int NOT NULL DEFAULT 0,
    preview_ms int NOT NULL DEFAULT 0,
    lease text,
    lease_until timestamptz,
    CHECK (state = 'draft' OR prefix <> ''),
    CHECK (state IN ('draft','processing') OR
        (pages > 0 AND duration_ms > 0 AND preview_ms BETWEEN 1 AND duration_ms))
);
-- Replace the original constraints once, without rescanning all scores on
-- every API and worker startup. Older databases allowed 12 or 24 covers.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='scores'::regclass AND conname='scores_price_range') THEN
        ALTER TABLE scores DROP CONSTRAINT IF EXISTS scores_price_check,
            ADD CONSTRAINT scores_price_range CHECK (price BETWEEN 0 AND 100000000);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='scores'::regclass AND conname='scores_cover_1_36') THEN
        ALTER TABLE scores DROP CONSTRAINT IF EXISTS scores_cover_check,
            DROP CONSTRAINT IF EXISTS scores_cover_range,
            ADD CONSTRAINT scores_cover_1_36 CHECK (cover BETWEEN 1 AND 36);
    END IF;
END;
$$;
-- Existing pilot databases and new installations use the same retry budget.
ALTER TABLE scores ADD COLUMN IF NOT EXISTS storage_failures integer NOT NULL DEFAULT 0 CHECK (storage_failures >= 0);
ALTER TABLE scores ADD COLUMN IF NOT EXISTS genres text[] NOT NULL DEFAULT '{}' CHECK (cardinality(genres) <= 5);
-- The seed refreshes the exact demo editions. Existing seller uploads
-- remain unmarked until explicitly identified as excerpts by their owner.
ALTER TABLE scores ADD COLUMN IF NOT EXISTS excerpt boolean NOT NULL DEFAULT false;
-- The same piece can be transposed in another edition. Empty means unknown.
ALTER TABLE scores ADD COLUMN IF NOT EXISTS tonality text NOT NULL DEFAULT ''
    CHECK (tonality = '' OR tonality ~ '^[ABCDEFG][#b]?m?$');
-- Older uploads have no range until their next processing job. MIDI zero is a valid key.
ALTER TABLE scores ADD COLUMN IF NOT EXISTS keyboard_low smallint,
    ADD COLUMN IF NOT EXISTS keyboard_high smallint CHECK (
        (keyboard_low IS NULL AND keyboard_high IS NULL) OR
        (keyboard_low IS NOT NULL AND keyboard_high IS NOT NULL AND
         keyboard_low BETWEEN 0 AND 127 AND keyboard_high BETWEEN keyboard_low AND 127)
    );
CREATE INDEX IF NOT EXISTS work_scores ON scores(work_id);
CREATE UNIQUE INDEX IF NOT EXISTS current_edition ON scores(work_id) WHERE state='published';
CREATE INDEX IF NOT EXISTS queue ON scores(created_at) WHERE state='processing';

-- A favorite targets the edition the listener actually heard.
CREATE TABLE IF NOT EXISTS favorites (
    user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    score_id text NOT NULL REFERENCES scores(id) ON DELETE CASCADE,
    saved_order bigint GENERATED ALWAYS AS IDENTITY,
    PRIMARY KEY (user_id,score_id)
);

-- A request is an expression of interest. It has no order or file access.
-- Store Unicode case-folded keys separately from the user's display text.
CREATE TABLE IF NOT EXISTS piece_requests (
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
    artist text NOT NULL CHECK (char_length(artist) BETWEEN 1 AND 120),
    title_key text NOT NULL,
    artist_key text NOT NULL,
    level int NOT NULL CHECK (level BETWEEN 1 AND 3),
    requested_order bigint GENERATED ALWAYS AS IDENTITY,
    UNIQUE (user_id,title_key,artist_key,level)
);

CREATE TABLE IF NOT EXISTS score_history (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    score_id text NOT NULL REFERENCES scores(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    actor text REFERENCES users(id),
    action text NOT NULL,
    reason text NOT NULL
);
CREATE INDEX IF NOT EXISTS history_for_score ON score_history(score_id,id);

-- A single durable switch shared by the API processes and operator CLI.
CREATE TABLE IF NOT EXISTS market_settings (
    singleton boolean PRIMARY KEY CHECK (singleton),
    sales_paused boolean NOT NULL DEFAULT false
);
INSERT INTO market_settings(singleton) VALUES (true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS orders (
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    buyer_id text NOT NULL REFERENCES users(id),
    seller_id text NOT NULL REFERENCES users(id),
    score_id text NOT NULL REFERENCES scores(id),
    amount int NOT NULL CHECK (amount > 0),
    currency text NOT NULL CHECK (currency = 'RUB'),
    created_at timestamptz NOT NULL DEFAULT now(),
    status text NOT NULL CHECK (status IN ('pending','paid','failed','cancelled'))
);
CREATE UNIQUE INDEX IF NOT EXISTS one_checkout ON orders(buyer_id,score_id) WHERE status IN ('pending','paid');
CREATE INDEX IF NOT EXISTS orders_by_buyer ON orders(buyer_id,created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS sales_by_seller ON orders(seller_id) WHERE status='paid';
CREATE INDEX IF NOT EXISTS pending_age ON orders(created_at) WHERE status='pending';

CREATE TABLE IF NOT EXISTS order_keys (
    buyer_id text NOT NULL REFERENCES users(id),
    idem_key text NOT NULL,
    order_id text NOT NULL REFERENCES orders(id),
    PRIMARY KEY (buyer_id,idem_key)
);

CREATE TABLE IF NOT EXISTS payment_events (
    event_id text PRIMARY KEY,
    order_id text NOT NULL REFERENCES orders(id),
    status text NOT NULL CHECK (status IN ('paid','failed','cancelled')),
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS purchases (
    buyer_id text NOT NULL REFERENCES users(id),
    score_id text NOT NULL REFERENCES scores(id),
    order_id text NOT NULL UNIQUE REFERENCES orders(id),
    purchased_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (buyer_id,score_id)
);
CREATE INDEX IF NOT EXISTS edition_sales ON purchases(score_id);

-- A verified buyer can rate an edition once, including after unlisting.
CREATE TABLE IF NOT EXISTS reviews (
    score_id text NOT NULL,
    buyer_id text NOT NULL,
    rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
    difficulty text NOT NULL CHECK (difficulty IN ('easier','asListed','harder')),
    PRIMARY KEY (score_id,buyer_id),
    FOREIGN KEY (buyer_id,score_id) REFERENCES purchases(buyer_id,score_id) ON DELETE CASCADE
);

-- A report refers to an immutable edition, including purchases no longer
-- listed for sale. Free published editions require no purchase.
CREATE TABLE IF NOT EXISTS corrections (
    id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
    reader_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    score_id text NOT NULL REFERENCES scores(id),
    idem_key text NOT NULL CHECK (char_length(idem_key) BETWEEN 1 AND 128),
    kind text NOT NULL CHECK (kind IN ('notation','legibility','audio','mismatch')),
    page int NOT NULL CHECK (page BETWEEN 1 AND 500),
    position_ms int CHECK (position_ms >= 0 AND position_ms < 900000),
    bar int CHECK (bar BETWEEN 1 AND 9999),
    hand text NOT NULL DEFAULT '' CHECK (hand IN ('','left','right')),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','unverified')),
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    UNIQUE (reader_id,idem_key)
);
CREATE INDEX IF NOT EXISTS corrections_by_reader ON corrections(reader_id,created_at DESC);
CREATE INDEX IF NOT EXISTS corrections_by_score ON corrections(score_id,created_at DESC);
CREATE INDEX IF NOT EXISTS corrections_queue ON corrections((status='pending') DESC,created_at DESC,id);
