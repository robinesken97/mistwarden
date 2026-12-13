-- Mistwarden (2026-12-13): per-campaign switch for telling players a creature's damage defenses; off for every campaign.

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN "playersSeeDefenses" BOOLEAN NOT NULL DEFAULT false;
