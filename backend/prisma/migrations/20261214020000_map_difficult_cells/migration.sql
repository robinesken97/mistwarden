-- Mistwarden, 2026-12-14 (C-p08): the squares of difficult terrain the DM painted on a map, as [{ x, y }] grid cells (validators/movement.ts).
-- AlterTable
ALTER TABLE "Map" ADD COLUMN     "difficultCells" JSONB NOT NULL DEFAULT '[]';
