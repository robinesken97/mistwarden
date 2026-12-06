-- Mistwarden (2026-12-06): optional GM level-up approval per campaign and per-character approval flag.

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN "requireLevelUpApproval" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Character" ADD COLUMN "levelUpApproved" BOOLEAN NOT NULL DEFAULT false;
