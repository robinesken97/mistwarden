-- Mistwarden, 2027-01-01: how many joined the campaign with its invitation
-- link, counted as they do. It was worked out as the places taken less the
-- accounts still on their way, which took a declined invitation and a deleted
-- account for somebody who had joined. A link that is on starts from that
-- figure, the best one known. Who they are is kept beside it, so that one who
-- left and comes back counts once; of those before this it is not known.
-- One statement, so a failure undoes all of it: Prisma runs and commits each statement of a file on its own.
DO $migration$ BEGIN

-- AlterTable
ALTER TABLE "CampaignInviteLink" ADD COLUMN "joined" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "joinedIds" TEXT[] DEFAULT ARRAY[]::TEXT[];

UPDATE "CampaignInviteLink" l
SET "joined" = GREATEST(0, l."uses" - (
  SELECT count(*)::int FROM "CampaignInvitation" i
  WHERE i."campaignId" = l."campaignId" AND i."viaLink" AND i."status" IN ('PENDING', 'DECLINED') AND i."createdAt" >= l."createdAt"
));

END $migration$;
