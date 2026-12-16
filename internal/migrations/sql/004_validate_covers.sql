-- The unversioned pilot stored numeric sprite positions without asset rows.
-- The runner pauses here until the one-time image import supplies those IDs.
ALTER TABLE scores VALIDATE CONSTRAINT scores_cover_asset;
