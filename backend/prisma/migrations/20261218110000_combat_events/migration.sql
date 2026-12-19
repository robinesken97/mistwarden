-- Mistwarden (2026-12-18): combat events resolved on the server (services/combatEvents.ts).
-- Additive only: a new table, a nullable column on DiceRoll and a campaign switch that is off.

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN     "playersSeeTargetNumbers" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "DiceRoll" ADD COLUMN     "combatEventId" TEXT;

-- CreateTable
CREATE TABLE "CombatEvent" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "groupId" TEXT,
    "data" JSONB NOT NULL,
    "secret" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CombatEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CombatEvent_campaignId_createdAt_idx" ON "CombatEvent"("campaignId", "createdAt");

-- CreateIndex
CREATE INDEX "CombatEvent_groupId_idx" ON "CombatEvent"("groupId");

-- CreateIndex
CREATE INDEX "DiceRoll_combatEventId_idx" ON "DiceRoll"("combatEventId");

-- AddForeignKey
ALTER TABLE "DiceRoll" ADD CONSTRAINT "DiceRoll_combatEventId_fkey" FOREIGN KEY ("combatEventId") REFERENCES "CombatEvent"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CombatEvent" ADD CONSTRAINT "CombatEvent_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
