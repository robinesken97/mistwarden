-- Mistwarden (2026-12-11): library sources with their edition, a campaign's edition, its source
-- overrides, its automation setting and the builder's ability score methods (services/librarySources.ts).

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN     "automation" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "edition" TEXT NOT NULL DEFAULT '2014',
ADD COLUMN     "abilityMethods" TEXT[] DEFAULT ARRAY['standard', 'pointBuy', 'roll', 'manual']::TEXT[];

-- CreateTable
CREATE TABLE "LibrarySource" (
    "tag" TEXT NOT NULL,
    "name" TEXT,
    "edition" TEXT NOT NULL DEFAULT '2014',
    "builtIn" BOOLEAN NOT NULL DEFAULT false,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LibrarySource_pkey" PRIMARY KEY ("tag")
);

-- CreateTable
CREATE TABLE "CampaignSource" (
    "campaignId" TEXT NOT NULL,
    "tag" TEXT NOT NULL,
    "allowed" BOOLEAN NOT NULL,

    CONSTRAINT "CampaignSource_pkey" PRIMARY KEY ("campaignId","tag")
);

-- CreateIndex
CREATE INDEX "CampaignSource_tag_idx" ON "CampaignSource"("tag");

-- AddForeignKey
ALTER TABLE "CampaignSource" ADD CONSTRAINT "CampaignSource_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignSource" ADD CONSTRAINT "CampaignSource_tag_fkey" FOREIGN KEY ("tag") REFERENCES "LibrarySource"("tag") ON DELETE CASCADE ON UPDATE CASCADE;


-- The editions the API takes; a String column, as Prisma enum values cannot start with a digit.
ALTER TABLE "Campaign" ADD CONSTRAINT "Campaign_edition_check" CHECK ("edition" IN ('2014', '2024'));
ALTER TABLE "LibrarySource" ADD CONSTRAINT "LibrarySource_edition_check" CHECK ("edition" IN ('2014', '2024'));

-- One source per tag the instance's library rows carry (campaign rows are the
-- campaign's own, homebrew "custom" has none), all 2014, untitled; the SRD built in.
INSERT INTO "LibrarySource" ("tag", "edition", "builtIn", "importedAt")
SELECT "source", '2014', "source" = 'srd', MIN("createdAt")
FROM (
  SELECT "source", "createdAt" FROM "CreatureTemplate" WHERE "campaignId" IS NULL
  UNION ALL SELECT "source", "createdAt" FROM "SpellTemplate" WHERE "campaignId" IS NULL
  UNION ALL SELECT "source", "createdAt" FROM "ItemTemplate" WHERE "campaignId" IS NULL
  UNION ALL SELECT "source", "createdAt" FROM "ClassTemplate" WHERE "campaignId" IS NULL
  UNION ALL SELECT "source", "createdAt" FROM "SubclassTemplate" WHERE "campaignId" IS NULL
  UNION ALL SELECT "source", "createdAt" FROM "SpeciesTemplate" WHERE "campaignId" IS NULL
  UNION ALL SELECT "source", "createdAt" FROM "BackgroundTemplate" WHERE "campaignId" IS NULL
  UNION ALL SELECT "source", "createdAt" FROM "FeatTemplate" WHERE "campaignId" IS NULL
) AS "rows"
WHERE "source" <> 'custom'
GROUP BY "source";
