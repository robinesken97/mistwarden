-- Mistwarden (2026-12-05): folders for scenes and personal notes, with their
-- order. Every existing scene and note starts at the top level, in the
-- natural order of its name.

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN     "sceneFolderOrder" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "CampaignMembership" ADD COLUMN     "noteFolderOrder" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "Map" ADD COLUMN     "folder" TEXT,
ADD COLUMN     "sortIndex" INTEGER;

-- AlterTable
ALTER TABLE "PersonalNote" ADD COLUMN     "folder" TEXT,
ADD COLUMN     "sortIndex" INTEGER;
