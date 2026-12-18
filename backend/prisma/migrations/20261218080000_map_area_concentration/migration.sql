-- Mistwarden, 2026-12-18 (D3, light from spells): the character whose concentration holds an area; the area ends with it. Additive, no backfill.
-- AlterTable
ALTER TABLE "MapArea" ADD COLUMN     "concentrationOf" TEXT;

-- CreateIndex
CREATE INDEX "MapArea_concentrationOf_idx" ON "MapArea"("concentrationOf");
