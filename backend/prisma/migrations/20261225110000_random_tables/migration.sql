-- A campaign's random tables, the DM's alone.
CREATE TABLE "CampaignTable" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "die" TEXT NOT NULL,
    "rows" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CampaignTable_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "CampaignTable_campaignId_idx" ON "CampaignTable"("campaignId");

ALTER TABLE "CampaignTable" ADD CONSTRAINT "CampaignTable_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
