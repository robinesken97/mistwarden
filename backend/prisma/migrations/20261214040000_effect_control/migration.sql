-- Mistwarden, 2026-12-14 (C-p06): the control an effect hands over (Dominate Person), on its ActiveEffect row (services/effectControl.ts).
-- AlterTable
ALTER TABLE "ActiveEffect" ADD COLUMN     "control" JSONB,
ADD COLUMN     "controlRounds" INTEGER;
