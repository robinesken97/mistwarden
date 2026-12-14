-- Mistwarden, 2026-12-14 (C-p12): a new campaign starts with Track encumbrance off. Existing campaigns keep their setting; an archive without it still imports with it on (campaignImporter.ts).
-- AlterTable
ALTER TABLE "Campaign" ALTER COLUMN "trackEncumbrance" SET DEFAULT false;
