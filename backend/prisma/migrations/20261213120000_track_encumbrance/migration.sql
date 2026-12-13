-- Mistwarden (2026-12-13): per-campaign switch for tracking carried weight and encumbrance; on for every existing campaign.

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN "trackEncumbrance" BOOLEAN NOT NULL DEFAULT true;
