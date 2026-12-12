-- Mistwarden (2026-12-12): death save proposals of the suggest mode, kept across restarts.

-- CreateTable
CREATE TABLE "DeathSaveProposal" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "characterId" TEXT NOT NULL,
    "step" JSONB NOT NULL,
    "change" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DeathSaveProposal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DeathSaveProposal_campaignId_characterId_idx" ON "DeathSaveProposal"("campaignId", "characterId");

-- AddForeignKey
ALTER TABLE "DeathSaveProposal" ADD CONSTRAINT "DeathSaveProposal_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeathSaveProposal" ADD CONSTRAINT "DeathSaveProposal_characterId_fkey" FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE CASCADE ON UPDATE CASCADE;
