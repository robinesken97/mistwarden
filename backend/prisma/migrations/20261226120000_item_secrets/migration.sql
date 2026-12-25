-- What an item on a sheet truly is while its player does not know, the DM's alone.
CREATE TABLE "ItemSecret" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "characterId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "visibleName" TEXT NOT NULL,
    "trueRow" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ItemSecret_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ItemSecret_campaignId_characterId_idx" ON "ItemSecret"("campaignId", "characterId");

CREATE INDEX "ItemSecret_characterId_idx" ON "ItemSecret"("characterId");

ALTER TABLE "ItemSecret" ADD CONSTRAINT "ItemSecret_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ItemSecret" ADD CONSTRAINT "ItemSecret_characterId_fkey" FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE CASCADE ON UPDATE CASCADE;
