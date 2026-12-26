ALTER TABLE "Campaign" ADD COLUMN     "endSessionAfterHours" INTEGER NOT NULL DEFAULT 24,
ADD COLUMN     "combatChangedAt" TIMESTAMP(3);
