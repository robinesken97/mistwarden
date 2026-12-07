-- Mistwarden (2026-12-07): what spending inspiration does per campaign: advantage, reroll or both.

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN "inspirationEffect" TEXT NOT NULL DEFAULT 'reroll';
