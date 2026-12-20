-- Mistwarden (2026-12-20): four preset themes instead of seventeen. The
-- instance's default theme and each user's own theme, where it names a retired
-- one, become the theme that took its place: light stays light, dark stays dark.
-- Only the themeId key of a user's preferences changes; `custom`, a current id
-- and an id this table does not know are left as they are. A second run finds
-- nothing more to change. The same table is RETIRED_THEME_IDS in
-- backend/src/validators/appearance.ts and RETIRED_THEMES in
-- frontend/src/themes.ts (keepInStep.test.ts).

UPDATE "SystemSettings" AS s
SET "themeId" = r.new_id
FROM (VALUES
  ('autumn-hearth', 'cozy-default'),
  ('desert-sand', 'cozy-default'),
  ('rose-garden', 'cozy-default'),
  ('dragonfire', 'cozy-default'),
  ('parchment-classic', 'cozy-default'),
  ('ocean-depths', 'slate-modern'),
  ('northern-frost', 'slate-modern'),
  ('enchanted-forest', 'slate-modern'),
  ('twilight-vale', 'slate-modern'),
  ('arcane-storm', 'slate-modern'),
  ('obsidian-night', 'mistwarden'),
  ('shadow-realm', 'mistwarden'),
  ('deep-dungeon', 'midnight-court')
) AS r(old_id, new_id)
WHERE s."themeId" = r.old_id;

UPDATE "User" AS u
SET "preferences" = jsonb_set(u."preferences", '{themeId}', to_jsonb(r.new_id))
FROM (VALUES
  ('autumn-hearth', 'cozy-default'),
  ('desert-sand', 'cozy-default'),
  ('rose-garden', 'cozy-default'),
  ('dragonfire', 'cozy-default'),
  ('parchment-classic', 'cozy-default'),
  ('ocean-depths', 'slate-modern'),
  ('northern-frost', 'slate-modern'),
  ('enchanted-forest', 'slate-modern'),
  ('twilight-vale', 'slate-modern'),
  ('arcane-storm', 'slate-modern'),
  ('obsidian-night', 'mistwarden'),
  ('shadow-realm', 'mistwarden'),
  ('deep-dungeon', 'midnight-court')
) AS r(old_id, new_id)
WHERE jsonb_typeof(u."preferences") = 'object'
  AND u."preferences"->>'themeId' = r.old_id;
