-- Mistwarden (2026-12-11): a campaign's rule parameters and content policy.

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN     "rules" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "contentPolicy" TEXT NOT NULL DEFAULT '2014-only';

-- A 2024 campaign listed 2024 books and only the 2014 ones its GM allowed: 2024-strict.
UPDATE "Campaign" SET "contentPolicy" = '2024-strict' WHERE "edition" = '2024';
