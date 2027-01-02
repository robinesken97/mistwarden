-- One statement, so a failure undoes all of it: Prisma runs and commits each statement of a file on its own.
DO $migration$ BEGIN

-- CreateTable
CREATE TABLE "AppliedChange" (
    "id" SERIAL NOT NULL,
    "campaignId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "targetId" TEXT,
    "kind" TEXT NOT NULL,
    "rowId" TEXT NOT NULL,
    "mapId" TEXT,
    "change" JSONB NOT NULL,
    "spent" BOOLEAN NOT NULL DEFAULT false,
    "undone" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AppliedChange_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AppliedChange_eventId_idx" ON "AppliedChange"("eventId");

-- CreateIndex
CREATE INDEX "AppliedChange_campaignId_rowId_idx" ON "AppliedChange"("campaignId", "rowId");

-- AddForeignKey
ALTER TABLE "AppliedChange" ADD CONSTRAINT "AppliedChange_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppliedChange" ADD CONSTRAINT "AppliedChange_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "CombatEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

END $migration$;
