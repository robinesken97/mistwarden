-- Mistwarden (2026-12-06): whether a campaign's players may read the text of
-- a library row imported from Markdown, which only the GM and an
-- administrator read otherwise. Today it covers spells only; later class,
-- species, background and feat texts; never creatures or items. Every
-- existing campaign starts with it off.

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN     "playersReadImportedTexts" BOOLEAN NOT NULL DEFAULT false;
