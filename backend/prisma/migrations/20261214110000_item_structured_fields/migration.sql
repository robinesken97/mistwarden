-- The item editor's structured fields (validators/items.ts, utils/rules/effects/itemFields.ts).
-- Existing rows are filled from their text fields by the backfill script
-- (src/scripts/backfillItemFields.ts); until then the editor reads the text.
ALTER TABLE "ItemTemplate" ADD COLUMN "material" TEXT NOT NULL DEFAULT 'none';
ALTER TABLE "ItemTemplate" ADD COLUMN "weaponCategory" TEXT;
ALTER TABLE "ItemTemplate" ADD COLUMN "weaponRange" TEXT;
ALTER TABLE "ItemTemplate" ADD COLUMN "rangeNormal" INTEGER;
ALTER TABLE "ItemTemplate" ADD COLUMN "rangeLong" INTEGER;
ALTER TABLE "ItemTemplate" ADD COLUMN "damageDice" TEXT;
ALTER TABLE "ItemTemplate" ADD COLUMN "damageType" TEXT;
ALTER TABLE "ItemTemplate" ADD COLUMN "hands" TEXT;
ALTER TABLE "ItemTemplate" ADD COLUMN "versatileDie" TEXT;
ALTER TABLE "ItemTemplate" ADD COLUMN "armorCategory" TEXT;
ALTER TABLE "ItemTemplate" ADD COLUMN "baseAc" INTEGER;
ALTER TABLE "ItemTemplate" ADD COLUMN "shieldAc" INTEGER;
