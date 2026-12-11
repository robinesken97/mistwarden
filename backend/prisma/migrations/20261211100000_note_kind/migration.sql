-- Mistwarden (2026-12-11): which tab of the Notes panel a personal note is on: 'note', 'lore' or 'session'. Existing notes stay 'note'.
-- `shared`: a lore note the GM has opened to the campaign's players to read.

-- AlterTable
ALTER TABLE "PersonalNote" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'note',
ADD COLUMN "shared" BOOLEAN NOT NULL DEFAULT false;
