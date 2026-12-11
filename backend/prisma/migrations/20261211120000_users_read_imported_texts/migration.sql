-- Mistwarden (2026-12-11): whether every signed-in user reads imported texts in the instance's library outside a campaign.

-- AlterTable
ALTER TABLE "SystemSettings" ADD COLUMN "usersReadImportedTexts" BOOLEAN NOT NULL DEFAULT false;
