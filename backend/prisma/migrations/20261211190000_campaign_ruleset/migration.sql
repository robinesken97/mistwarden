-- Mistwarden (2026-12-11): a campaign's rule parameters and content policy.

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN     "rules" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "contentPolicy" TEXT NOT NULL DEFAULT '2014-only';

-- A 2024 campaign gets the 2024 default: its 2024 books, with 2014 books as the fallback.
UPDATE "Campaign" SET "contentPolicy" = '2024-legacy-fallback' WHERE "edition" = '2024';
