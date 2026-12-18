-- Mistwarden (2026-12-13): players' AI writing help. Additive only: two campaign settings (off, 10 a day) and the drafts the AI wrote.
-- Reverse: DROP TABLE "AiDraft"; ALTER TABLE "Campaign" DROP COLUMN "aiDraftsPerDay", DROP COLUMN "playersMayUseAi";

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN "aiDraftsPerDay" INTEGER NOT NULL DEFAULT 10,
ADD COLUMN "playersMayUseAi" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "AiDraft" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "label" TEXT,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiDraft_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AiDraft_campaignId_userId_createdAt_idx" ON "AiDraft"("campaignId", "userId", "createdAt");

-- AddForeignKey
ALTER TABLE "AiDraft" ADD CONSTRAINT "AiDraft_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiDraft" ADD CONSTRAINT "AiDraft_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
