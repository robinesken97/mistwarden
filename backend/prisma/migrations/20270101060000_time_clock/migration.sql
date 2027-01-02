-- One statement, so a failure undoes all of it: Prisma runs and commits each statement of a file on its own.
DO $migration$ BEGIN

-- CreateTable
CREATE TABLE "TimeClock" (
    "campaignId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "minutes" INTEGER NOT NULL,
    "source" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "TimeClock_pkey" PRIMARY KEY ("campaignId","key")
);

-- AddForeignKey
ALTER TABLE "TimeClock" ADD CONSTRAINT "TimeClock_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

END $migration$;
