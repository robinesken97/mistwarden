-- Mistwarden (2026-12-06): a map's optional night picture, shown instead of
-- its picture while the time of day is a night period. Every existing map
-- starts without one.

-- AlterTable
ALTER TABLE "Map" ADD COLUMN     "nightImageUrl" TEXT;
