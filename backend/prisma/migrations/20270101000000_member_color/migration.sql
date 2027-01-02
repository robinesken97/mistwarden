-- A colour of their own for each campaign member (utils/memberColors.ts).
-- One statement, so a failure undoes all of it: Prisma runs and commits each statement of a file on its own.
DO $migration$ BEGIN

ALTER TABLE "CampaignMembership" ADD COLUMN "color" TEXT;

-- Members already there: the twelve colours in the order they joined, past those a colour from their place.
UPDATE "CampaignMembership" AS m SET "color" = COALESCE(
  (ARRAY['#e05252', '#e0873f', '#d9c33c', '#5fbf5f', '#3fbfa3', '#45a8e0', '#5b6fe0', '#9b5fd9', '#d95fb0', '#b0785a', '#e8e6df', '#8fa0b8'])[o.place],
  -- each channel 80 to ff, so it shows on a dark map
  '#' || to_hex((((o.place * 2654435761) % 16777216) & 8355711) | 8421504)
)
FROM (SELECT id, row_number() OVER (PARTITION BY "campaignId" ORDER BY "joinedAt", id) AS place FROM "CampaignMembership") AS o
WHERE m.id = o.id;

CREATE UNIQUE INDEX "CampaignMembership_campaignId_color_key" ON "CampaignMembership"("campaignId", "color");

END $migration$;
