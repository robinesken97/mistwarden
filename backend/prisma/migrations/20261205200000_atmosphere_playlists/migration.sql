-- Added for Mistwarden on 2026-12-05.
-- CreateTable
CREATE TABLE "AtmospherePlaylist" (
    "id" TEXT NOT NULL,
    "campaignId" TEXT,
    "ownerUserId" TEXT,
    "name" TEXT NOT NULL,
    "shuffle" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AtmospherePlaylist_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AtmospherePlaylistTrack" (
    "id" TEXT NOT NULL,
    "playlistId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "durationSeconds" DOUBLE PRECISION,

    CONSTRAINT "AtmospherePlaylistTrack_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AtmospherePlaylist_campaignId_idx" ON "AtmospherePlaylist"("campaignId");

-- CreateIndex
CREATE INDEX "AtmospherePlaylist_ownerUserId_idx" ON "AtmospherePlaylist"("ownerUserId");

-- CreateIndex
CREATE INDEX "AtmospherePlaylistTrack_playlistId_idx" ON "AtmospherePlaylistTrack"("playlistId");

-- CreateIndex
CREATE INDEX "AtmospherePlaylistTrack_assetId_idx" ON "AtmospherePlaylistTrack"("assetId");

-- AddForeignKey
ALTER TABLE "AtmospherePlaylist" ADD CONSTRAINT "AtmospherePlaylist_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AtmospherePlaylist" ADD CONSTRAINT "AtmospherePlaylist_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AtmospherePlaylistTrack" ADD CONSTRAINT "AtmospherePlaylistTrack_playlistId_fkey" FOREIGN KEY ("playlistId") REFERENCES "AtmospherePlaylist"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AtmospherePlaylistTrack" ADD CONSTRAINT "AtmospherePlaylistTrack_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "Asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;
