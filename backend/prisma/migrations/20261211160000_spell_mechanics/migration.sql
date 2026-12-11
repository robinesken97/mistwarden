-- Mistwarden (2026-12-11): a spell's mechanics, read from its description (services/spellMechanics.ts).

-- AlterTable
ALTER TABLE "SpellTemplate" ADD COLUMN     "attackType" TEXT,
ADD COLUMN     "castingTimeKind" TEXT,
ADD COLUMN     "damage" TEXT,
ADD COLUMN     "higherLevel" TEXT,
ADD COLUMN     "saveAbility" TEXT;
