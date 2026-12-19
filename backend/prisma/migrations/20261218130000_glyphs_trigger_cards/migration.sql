-- Mistwarden (2026-12-18): Glyph of Warding as a trigger (MapArea: what sets it off, its burst, the spell it holds) and
-- the open trigger cards (TriggerCard), kept so a restart loses none (services/areaTriggers.ts).
-- Additive only: nullable columns and one with a default that keeps today's reading (a creature moving in), and a new table.
-- AlterTable
ALTER TABLE "MapArea" ADD COLUMN     "burstFt" INTEGER,
ADD COLUMN     "storedSpellId" TEXT,
ADD COLUMN     "storedSpellLevel" INTEGER,
ADD COLUMN     "storedSpellName" TEXT,
ADD COLUMN     "triggerDoorId" TEXT,
ADD COLUMN     "triggerOn" TEXT NOT NULL DEFAULT 'enter';

-- CreateTable
CREATE TABLE "TriggerCard" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "mapId" TEXT NOT NULL,
    "card" JSONB NOT NULL,
    "area" JSONB NOT NULL,
    "token" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TriggerCard_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TriggerCard_campaignId_mapId_idx" ON "TriggerCard"("campaignId", "mapId");

-- AddForeignKey
ALTER TABLE "TriggerCard" ADD CONSTRAINT "TriggerCard_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TriggerCard" ADD CONSTRAINT "TriggerCard_mapId_fkey" FOREIGN KEY ("mapId") REFERENCES "Map"("id") ON DELETE CASCADE ON UPDATE CASCADE;

