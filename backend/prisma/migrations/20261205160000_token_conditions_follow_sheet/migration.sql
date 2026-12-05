-- Mistwarden (2026-12-05): a token linked to a character carries the
-- conditions the character's sheet records, and the sheet keeps them
-- (backend/src/utils/sheetConditions.ts). Until now the two lists were kept
-- apart. This brings them together once, losing nothing: each sheet takes
-- every listed condition its coupled tokens carry, then each coupled token
-- carries every listed condition its sheet records. Coupled: the token names
-- a 5E or Horror d100 character of the map's own campaign whose owner is
-- still a member. Names are matched trimmed and in any case. A 5E token's
-- Exhausted is the sheet's exhaustion level (at least 1), or the word
-- 'exhausted' a sheet from before exhaustion had levels still holds.

-- The listed conditions: the name matched, the name a token carries, and
-- where a Horror d100 sheet ticks it.
CREATE TEMPORARY TABLE "_listed_condition" (system TEXT, name TEXT, label TEXT, sheet_key TEXT);
INSERT INTO "_listed_condition" (system, name, label, sheet_key) VALUES
  ('FIFTH_EDITION', 'blinded', 'Blinded', NULL),
  ('FIFTH_EDITION', 'charmed', 'Charmed', NULL),
  ('FIFTH_EDITION', 'deafened', 'Deafened', NULL),
  ('FIFTH_EDITION', 'exhausted', 'Exhausted', NULL),
  ('FIFTH_EDITION', 'frightened', 'Frightened', NULL),
  ('FIFTH_EDITION', 'grappled', 'Grappled', NULL),
  ('FIFTH_EDITION', 'incapacitated', 'Incapacitated', NULL),
  ('FIFTH_EDITION', 'invisible', 'Invisible', NULL),
  ('FIFTH_EDITION', 'paralyzed', 'Paralyzed', NULL),
  ('FIFTH_EDITION', 'petrified', 'Petrified', NULL),
  ('FIFTH_EDITION', 'poisoned', 'Poisoned', NULL),
  ('FIFTH_EDITION', 'prone', 'Prone', NULL),
  ('FIFTH_EDITION', 'restrained', 'Restrained', NULL),
  ('FIFTH_EDITION', 'stunned', 'Stunned', NULL),
  ('FIFTH_EDITION', 'unconscious', 'Unconscious', NULL),
  ('HORROR_D100', 'major wound', 'Major Wound', 'majorWound'),
  ('HORROR_D100', 'dying', 'Dying', 'dying'),
  ('HORROR_D100', 'unconscious', 'Unconscious', 'unconscious'),
  ('HORROR_D100', 'temporary insanity', 'Temporary Insanity', 'temporaryInsanity');

-- Each coupled token's character and its token, by map.
CREATE TEMPORARY TABLE "_coupled_token" AS
SELECT m.id AS map_id, t.ord, ch.id AS character_id, ch."gameSystem"::text AS system, t.token
FROM "Map" m
CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(m.tokens) = 'array' THEN m.tokens ELSE '[]'::jsonb END) WITH ORDINALITY AS t(token, ord)
JOIN "Character" ch
  ON jsonb_typeof(t.token) = 'object'
  AND ch.id = t.token ->> 'characterId'
  AND ch."campaignId" = m."campaignId"
  AND ch."gameSystem"::text IN ('FIFTH_EDITION', 'HORROR_D100')
  AND jsonb_typeof(ch.data) = 'object'
JOIN "CampaignMembership" cm ON cm."userId" = ch."userId" AND cm."campaignId" = ch."campaignId";

-- The listed conditions each character's coupled tokens carry.
CREATE TEMPORARY TABLE "_token_mark" AS
SELECT DISTINCT k.character_id, k.system, l.name, l.sheet_key
FROM "_coupled_token" k
CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(k.token -> 'conditions') = 'array' THEN k.token -> 'conditions' ELSE '[]'::jsonb END) AS c(condition)
JOIN "_listed_condition" l
  ON l.system = k.system AND jsonb_typeof(c.condition) = 'string' AND l.name = lower(btrim(c.condition #>> '{}'));

-- 5E sheets: each listed condition added by name in lower case, as the
-- sheet's boxes write it; Exhausted as exhaustion level 1 on a sheet with none.
UPDATE "Character" ch SET
  data = jsonb_set(ch.data, '{conditions}', COALESCE(ch.data -> 'conditions', '[]'::jsonb) || a.added)
    || CASE
         WHEN a.exhausted
           AND NOT (CASE WHEN jsonb_typeof(ch.data -> 'exhaustionLevel') = 'number' THEN (ch.data ->> 'exhaustionLevel')::numeric > 0 ELSE false END)
           AND NOT EXISTS (
             SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ch.data -> 'conditions') = 'array' THEN ch.data -> 'conditions' ELSE '[]'::jsonb END) e
             WHERE jsonb_typeof(e) = 'string' AND lower(btrim(e #>> '{}')) = 'exhausted')
         THEN '{"exhaustionLevel": 1}'::jsonb
         ELSE '{}'::jsonb
       END,
  "updatedAt" = NOW()
FROM (
  SELECT k.character_id,
    COALESCE(jsonb_agg(to_jsonb(k.name) ORDER BY k.name) FILTER (
      WHERE k.name <> 'exhausted' AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(c.data -> 'conditions') = 'array' THEN c.data -> 'conditions' ELSE '[]'::jsonb END) e
        WHERE jsonb_typeof(e) = 'string' AND lower(btrim(e #>> '{}')) = k.name)
    ), '[]'::jsonb) AS added,
    bool_or(k.name = 'exhausted') AS exhausted
  FROM "_token_mark" k
  JOIN "Character" c ON c.id = k.character_id
  WHERE k.system = 'FIFTH_EDITION'
  GROUP BY k.character_id
) a
WHERE ch.id = a.character_id
  AND COALESCE(jsonb_typeof(ch.data -> 'conditions'), 'array') = 'array'
  AND (
    a.added <> '[]'::jsonb
    OR (
      a.exhausted
      AND NOT (CASE WHEN jsonb_typeof(ch.data -> 'exhaustionLevel') = 'number' THEN (ch.data ->> 'exhaustionLevel')::numeric > 0 ELSE false END)
      AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ch.data -> 'conditions') = 'array' THEN ch.data -> 'conditions' ELSE '[]'::jsonb END) e
        WHERE jsonb_typeof(e) = 'string' AND lower(btrim(e #>> '{}')) = 'exhausted')
    )
  );

-- Horror d100 sheets: each listed condition ticked.
UPDATE "Character" ch SET
  data = jsonb_set(ch.data, '{conditions}', COALESCE(ch.data -> 'conditions', '{}'::jsonb) || h.ticks),
  "updatedAt" = NOW()
FROM (
  SELECT character_id, jsonb_object_agg(sheet_key, true) AS ticks
  FROM "_token_mark"
  WHERE system = 'HORROR_D100'
  GROUP BY character_id
) h
WHERE ch.id = h.character_id
  AND COALESCE(jsonb_typeof(ch.data -> 'conditions'), 'object') = 'object'
  AND NOT (COALESCE(ch.data -> 'conditions', '{}'::jsonb) @> h.ticks);

-- The listed conditions each coupled character's sheet records now.
CREATE TEMPORARY TABLE "_sheet_label" AS
SELECT DISTINCT ch.id AS character_id, l.label
FROM "Character" ch
JOIN "_listed_condition" l ON l.system = ch."gameSystem"::text
WHERE ch.id IN (SELECT character_id FROM "_coupled_token")
  AND (
    (l.system = 'FIFTH_EDITION' AND (
      EXISTS (
        SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(ch.data -> 'conditions') = 'array' THEN ch.data -> 'conditions' ELSE '[]'::jsonb END) e
        WHERE jsonb_typeof(e) = 'string' AND lower(btrim(e #>> '{}')) = l.name)
      OR (l.name = 'exhausted' AND CASE WHEN jsonb_typeof(ch.data -> 'exhaustionLevel') = 'number' THEN (ch.data ->> 'exhaustionLevel')::numeric > 0 ELSE false END)))
    OR (l.system = 'HORROR_D100' AND jsonb_typeof(ch.data -> 'conditions') = 'object' AND ch.data -> 'conditions' -> l.sheet_key = 'true'::jsonb)
  );

-- Each coupled token: the listed conditions its sheet records that it does
-- not carry yet, added after its own, every other token as it was.
UPDATE "Map" m SET tokens = (
  SELECT jsonb_agg(
    CASE WHEN k.character_id IS NULL THEN t.token
    ELSE jsonb_set(
      t.token,
      '{conditions}',
      (CASE WHEN jsonb_typeof(t.token -> 'conditions') = 'array' THEN t.token -> 'conditions' ELSE '[]'::jsonb END)
        || COALESCE((
          SELECT jsonb_agg(to_jsonb(s.label) ORDER BY s.label)
          FROM "_sheet_label" s
          WHERE s.character_id = k.character_id
            AND NOT EXISTS (
              SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(t.token -> 'conditions') = 'array' THEN t.token -> 'conditions' ELSE '[]'::jsonb END) x
              WHERE jsonb_typeof(x) = 'string' AND lower(btrim(x #>> '{}')) = lower(s.label))
        ), '[]'::jsonb))
    END
    ORDER BY t.ord)
  FROM jsonb_array_elements(m.tokens) WITH ORDINALITY AS t(token, ord)
  LEFT JOIN "_coupled_token" k ON k.map_id = m.id AND k.ord = t.ord
)
WHERE m.id IN (SELECT map_id FROM "_coupled_token");

DROP TABLE "_sheet_label";
DROP TABLE "_token_mark";
DROP TABLE "_coupled_token";
DROP TABLE "_listed_condition";
