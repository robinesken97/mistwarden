-- Mistwarden (2026-12-04): the tag on the picture of a map drawn in the app is
-- mistwarden-drawn-map, no longer cozyvtt-drawn-map. The code still reads the
-- old one, for a backup restored from before this migration.
UPDATE "Asset"
SET "tags" = CASE
  WHEN 'mistwarden-drawn-map' = ANY("tags") THEN array_remove("tags", 'cozyvtt-drawn-map')
  ELSE array_replace("tags", 'cozyvtt-drawn-map', 'mistwarden-drawn-map')
END
WHERE 'cozyvtt-drawn-map' = ANY("tags");
