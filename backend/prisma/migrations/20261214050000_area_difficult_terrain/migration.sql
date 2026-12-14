-- Mistwarden, 2026-12-14 (terrain): an area's squares as difficult terrain (Spike Growth, Web), apart from what it does to creatures inside.
-- AlterTable
ALTER TABLE "MapArea" ADD COLUMN     "difficultTerrain" BOOLEAN NOT NULL DEFAULT false;
