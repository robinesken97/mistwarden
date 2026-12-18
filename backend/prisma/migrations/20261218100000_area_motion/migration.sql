-- Mistwarden, 2026-12-18 (D2): an area's movement cost (Plant Growth), when its dice are dealt (Spike Growth, Flaming Sphere), and the concentration that holds it.
-- AlterTable
ALTER TABLE "MapArea" ADD COLUMN     "movementCost" INTEGER,
ADD COLUMN     "damageWhen" TEXT NOT NULL DEFAULT 'enter',
ADD COLUMN     "concentrationOf" TEXT;
