-- Added for Mistwarden on 2026-12-05.
-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN "moodsSeeded" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "AtmosphereMood" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT,
    "ownerUserId" TEXT,
    "name" TEXT NOT NULL,
    "hue" TEXT NOT NULL,
    "effect" TEXT,
    "playlistId" TEXT,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AtmosphereMood_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AtmosphereMood_campaignId_idx" ON "AtmosphereMood"("campaignId");

-- CreateIndex
CREATE INDEX "AtmosphereMood_ownerUserId_idx" ON "AtmosphereMood"("ownerUserId");

-- CreateIndex
CREATE INDEX "AtmosphereMood_playlistId_idx" ON "AtmosphereMood"("playlistId");

-- AddForeignKey
ALTER TABLE "AtmosphereMood" ADD CONSTRAINT "AtmosphereMood_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AtmosphereMood" ADD CONSTRAINT "AtmosphereMood_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AtmosphereMood" ADD CONSTRAINT "AtmosphereMood_playlistId_fkey" FOREIGN KEY ("playlistId") REFERENCES "AtmospherePlaylist"("id") ON DELETE SET NULL ON UPDATE CASCADE;
