-- Mistwarden, 2026-12-13: the conditions an effect row put on its target, cleared only by that row when it ends (services/effectConditions.ts).
-- AlterTable
ALTER TABLE "ActiveEffect" ADD COLUMN     "setConditions" TEXT[] DEFAULT ARRAY[]::TEXT[];
