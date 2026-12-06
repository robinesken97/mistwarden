-- Mistwarden (2026-12-06): whether a campaign's players may read the text of
-- a spell imported from Markdown, which only the GM and an administrator
-- read otherwise. Every existing campaign starts with it off.

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN     "playersReadImportedSpells" BOOLEAN NOT NULL DEFAULT false;
