-- Mistwarden (2026-12-13): the classes whose spell list has a spell, for filtering a spell picker by class.

-- AlterTable
ALTER TABLE "SpellTemplate" ADD COLUMN     "classes" TEXT[] DEFAULT ARRAY[]::TEXT[];
