-- Mistwarden (2026-12-14): the order of the gallery's folders. Every existing
-- gallery keeps its folders in the natural order of their names.

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN     "galleryFolderOrder" JSONB NOT NULL DEFAULT '[]';
