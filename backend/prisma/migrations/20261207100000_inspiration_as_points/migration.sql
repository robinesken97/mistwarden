-- Mistwarden (2026-12-07): inspiration as a GM-awarded count per campaign.

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN "inspirationAsPoints" BOOLEAN NOT NULL DEFAULT false;
