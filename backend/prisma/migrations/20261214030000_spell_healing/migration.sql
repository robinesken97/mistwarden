-- Mistwarden, 2026-12-14 (C-p02): the hit points a healing spell gives back ("1d8+mod", "4d8+15", "70"). Null until the spell is read again
-- (re-seed, Markdown import or scripts/backfillSpellMechanics); no data is written here.
-- AlterTable
ALTER TABLE "SpellTemplate" ADD COLUMN     "healing" TEXT;
