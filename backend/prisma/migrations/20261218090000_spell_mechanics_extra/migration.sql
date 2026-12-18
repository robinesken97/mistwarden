-- Mistwarden, 2026-12-18 (A4): more mechanics read from a spell's text: projectiles and their step per slot level (Magic Missile,
-- Scorching Ray), damage at the end of the target's next turn and what a miss deals (Acid Arrow), a hit point pool (Sleep), and what a
-- successful save leaves of the damage (half or none). All nullable; null until the spell is read again
-- (re-seed, Markdown import or scripts/backfillSpellMechanics); no data is written here.
-- AlterTable
ALTER TABLE "SpellTemplate" ADD COLUMN     "delayedDamage" TEXT,
ADD COLUMN     "hpPool" TEXT,
ADD COLUMN     "missEffect" TEXT,
ADD COLUMN     "projectiles" INTEGER,
ADD COLUMN     "projectilesPerSlot" INTEGER,
ADD COLUMN     "saveEffect" TEXT;
