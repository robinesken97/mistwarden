-- Mistwarden (2026-12-12): the initiative tracker's state, kept across restarts.

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN     "combatState" JSONB;
