-- Mistwarden, 2027-01-01: an administrator marks a library source, or one of
-- its entries, as DM only. Nothing is marked by this migration. A campaign's DM
-- may show a marked entry to the players there (CampaignShownEntry).
-- One statement, so a failure undoes all of it: Prisma runs and commits each statement of a file on its own.
DO $migration$ BEGIN

-- AlterTable
ALTER TABLE "CreatureTemplate" ADD COLUMN     "dmOnly" BOOLEAN;

-- AlterTable
ALTER TABLE "SpellTemplate" ADD COLUMN     "dmOnly" BOOLEAN;

-- AlterTable
ALTER TABLE "ClassTemplate" ADD COLUMN     "dmOnly" BOOLEAN;

-- AlterTable
ALTER TABLE "SubclassTemplate" ADD COLUMN     "dmOnly" BOOLEAN;

-- AlterTable
ALTER TABLE "ItemTemplate" ADD COLUMN     "dmOnly" BOOLEAN;

-- AlterTable
ALTER TABLE "LibrarySource" ADD COLUMN     "dmOnly" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "SpeciesTemplate" ADD COLUMN     "dmOnly" BOOLEAN;

-- AlterTable
ALTER TABLE "BackgroundTemplate" ADD COLUMN     "dmOnly" BOOLEAN;

-- AlterTable
ALTER TABLE "FeatTemplate" ADD COLUMN     "dmOnly" BOOLEAN;

-- CreateTable
CREATE TABLE "CampaignShownEntry" (
    "campaignId" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,

    CONSTRAINT "CampaignShownEntry_pkey" PRIMARY KEY ("campaignId","entryId")
);

-- AddForeignKey
ALTER TABLE "CampaignShownEntry" ADD CONSTRAINT "CampaignShownEntry_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

END $migration$;
