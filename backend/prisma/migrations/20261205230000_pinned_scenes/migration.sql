-- Mistwarden (2026-12-05): scenes the GM pins to the top of the Scenes panel.
-- Every existing scene starts unpinned.

-- AlterTable
ALTER TABLE "Map" ADD COLUMN     "pinnedAt" TIMESTAMP(3);
