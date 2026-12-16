CREATE TABLE IF NOT EXISTS editorial_entries (
    kind text NOT NULL CHECK (kind IN ('article','composer','cycle','collection','banner')),
    slug text NOT NULL,
    title text NOT NULL,
    asset_id integer NOT NULL REFERENCES media_assets(id),
    position integer NOT NULL,
    revision integer NOT NULL DEFAULT 1,
    archived boolean NOT NULL DEFAULT false,
    body jsonb NOT NULL,
    PRIMARY KEY (kind, slug)
);
-- Both kinds share the same /?collection= URL namespace.
CREATE UNIQUE INDEX IF NOT EXISTS editorial_collection_slug ON editorial_entries(slug)
    WHERE kind IN ('cycle', 'collection');
CREATE INDEX IF NOT EXISTS editorial_asset ON editorial_entries(asset_id);
CREATE TABLE IF NOT EXISTS editorial_revisions (
    kind text NOT NULL,
    slug text NOT NULL,
    revision integer NOT NULL,
    document jsonb NOT NULL,
    editor_id text REFERENCES users(id),
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (kind,slug,revision),
    FOREIGN KEY (kind,slug) REFERENCES editorial_entries(kind,slug)
);

CREATE TABLE IF NOT EXISTS edition_sources (
    number integer PRIMARY KEY CHECK (number > 0),
    base integer,
    title text NOT NULL,
    composer text NOT NULL,
    level integer NOT NULL,
    mutopia integer,
    source text NOT NULL,
    arranger text NOT NULL DEFAULT '',
    excerpt boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS edition_guides (
    id integer PRIMARY KEY CHECK (id = 1),
    data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object')
);

ALTER TABLE scores ADD COLUMN IF NOT EXISTS custom_cover boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS scores_cover ON scores(cover);
DO $$
BEGIN
    -- Old installations already have numbered covers. Enforce the FK on
    -- writes immediately, then validate historical rows after image import.
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='scores'::regclass AND conname='scores_cover_asset') THEN
        ALTER TABLE scores DROP CONSTRAINT IF EXISTS scores_cover_check,
            DROP CONSTRAINT IF EXISTS scores_cover_range,
            DROP CONSTRAINT IF EXISTS scores_cover_1_36,
            ADD CONSTRAINT scores_cover_asset FOREIGN KEY (cover) REFERENCES media_assets(id) NOT VALID;
    END IF;
END;
$$;
