-- Mistwarden (2026-12-18): Character.npc, the NPC / player-character mark that survives a GM hand-over (services/sheetHp.ts).
-- Additive only: a nullable column, no default, no row written. Null keeps today's reading (by the owner's role)
-- until src/scripts/backfillNpcMark.ts marks the campaign sheets.

-- AlterTable
ALTER TABLE "Character" ADD COLUMN     "npc" BOOLEAN;
