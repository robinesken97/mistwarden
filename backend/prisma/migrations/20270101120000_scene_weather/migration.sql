-- The weather belongs to the scene, with the boxes no weather falls inside; before, one effect lay over the whole campaign.
-- One statement, so a failure undoes all of it: Prisma runs and commits each statement of a file on its own.
DO $migration$ BEGIN

ALTER TABLE "Map" ADD COLUMN     "weather" JSONB,
ADD COLUMN     "shelteredAreas" JSONB NOT NULL DEFAULT '[]';
-- What the server worked out each player saw of the sheltered areas.
ALTER TABLE "MapExploration" ADD COLUMN     "shelterSeen" JSONB;

-- The effect a campaign had goes onto the scene it shows, as the nearest new kind: pale streaks of wind become leaves in a gale
-- to the east. An effect no version knew is dropped, as the page drew nothing for it.
UPDATE "Map" m
SET "weather" = CASE c."vibeSettings"->>'atmosphereEffect'
      WHEN 'wind' THEN '{"kind":"leaves","wind":1,"direction":90,"density":0.5}'::jsonb
      ELSE jsonb_build_object('kind', c."vibeSettings"->>'atmosphereEffect', 'wind', 0.5, 'direction', 180, 'density', 0.5)
    END
FROM "Campaign" c
WHERE m.id = c."currentMapId"
  AND jsonb_typeof(c."vibeSettings") = 'object'
  AND c."vibeSettings"->>'atmosphereEffect' IN ('rain', 'mist', 'leaves', 'sparkles', 'snow', 'wind');

UPDATE "Campaign" SET "vibeSettings" = "vibeSettings" - 'atmosphereEffect'
WHERE jsonb_typeof("vibeSettings") = 'object' AND "vibeSettings" ? 'atmosphereEffect';

UPDATE "AtmosphereMood" SET "effect" = 'leaves' WHERE "effect" = 'wind';

END $migration$;
