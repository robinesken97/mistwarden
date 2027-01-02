-- One statement, so a failure undoes all of it: Prisma runs and commits each statement of a file on its own.
DO $migration$ BEGIN

-- CreateTable
CREATE TABLE "RestCardTaken" (
    "offerId" TEXT NOT NULL,
    "characterId" TEXT NOT NULL,
    "takenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RestCardTaken_pkey" PRIMARY KEY ("offerId")
);

-- CreateIndex
CREATE INDEX "RestCardTaken_characterId_idx" ON "RestCardTaken"("characterId");

-- AddForeignKey
ALTER TABLE "RestCardTaken" ADD CONSTRAINT "RestCardTaken_characterId_fkey" FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE CASCADE ON UPDATE CASCADE;

END $migration$;
