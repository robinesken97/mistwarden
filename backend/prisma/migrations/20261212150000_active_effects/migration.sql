-- Mistwarden (2026-12-12): effects on a character or an unbound token, with a round clock and a concentration link.

-- CreateTable
CREATE TABLE "ActiveEffect" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "targetCharacterId" TEXT,
    "targetTokenId" TEXT,
    "sourceCharacterId" TEXT,
    "sourceTokenId" TEXT,
    "appliedById" TEXT,
    "concentrationOf" TEXT,
    "clockTokenId" TEXT,
    "remainingRounds" INTEGER,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "pending" BOOLEAN NOT NULL DEFAULT false,
    "effect" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActiveEffect_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ActiveEffect_campaignId_idx" ON "ActiveEffect"("campaignId");

-- CreateIndex
CREATE INDEX "ActiveEffect_targetCharacterId_idx" ON "ActiveEffect"("targetCharacterId");

-- CreateIndex
CREATE INDEX "ActiveEffect_targetTokenId_idx" ON "ActiveEffect"("targetTokenId");

-- CreateIndex
CREATE INDEX "ActiveEffect_concentrationOf_idx" ON "ActiveEffect"("concentrationOf");

-- AddForeignKey
ALTER TABLE "ActiveEffect" ADD CONSTRAINT "ActiveEffect_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActiveEffect" ADD CONSTRAINT "ActiveEffect_targetCharacterId_fkey" FOREIGN KEY ("targetCharacterId") REFERENCES "Character"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActiveEffect" ADD CONSTRAINT "ActiveEffect_appliedById_fkey" FOREIGN KEY ("appliedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
