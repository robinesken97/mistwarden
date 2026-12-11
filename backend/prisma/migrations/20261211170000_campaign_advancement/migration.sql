-- Mistwarden (2026-12-11): how a campaign's characters level, "milestone" or "xp".

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN     "advancement" TEXT NOT NULL DEFAULT 'milestone';
