-- One statement, so a failure undoes all of it: Prisma runs and commits each statement of a file on its own.
DO $migration$ BEGIN

-- AlterTable
ALTER TABLE "Map" ADD COLUMN     "travel" JSONB,
ADD COLUMN     "travelFrom" JSONB;

-- CreateTable
CREATE TABLE "TravelWalk" (
    "campaignId" TEXT NOT NULL,
    "dayId" TEXT NOT NULL,
    "mapId" TEXT NOT NULL,
    "day" JSONB NOT NULL,
    "undo" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TravelWalk_pkey" PRIMARY KEY ("campaignId","dayId")
);

-- CreateIndex
CREATE INDEX "TravelWalk_mapId_idx" ON "TravelWalk"("mapId");

-- AddForeignKey
ALTER TABLE "TravelWalk" ADD CONSTRAINT "TravelWalk_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TravelWalk" ADD CONSTRAINT "TravelWalk_mapId_fkey" FOREIGN KEY ("mapId") REFERENCES "Map"("id") ON DELETE CASCADE ON UPDATE CASCADE;

END $migration$;
