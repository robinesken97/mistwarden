-- What a trap does when it goes off (services/trapAttacks.ts, areaZones.ts zoneDamage): attack rolls, a second kind of damage, what a save leaves of each, a condition no save prevents and the check to get free. Additive: an existing trigger has none of it.
ALTER TABLE "MapArea" ADD COLUMN     "attack" JSONB,
ADD COLUMN     "conditionAlways" TEXT,
ADD COLUMN     "damageOnSave" TEXT,
ADD COLUMN     "escapeAbility" TEXT,
ADD COLUMN     "escapeDc" INTEGER,
ADD COLUMN     "extraDamage" TEXT,
ADD COLUMN     "extraDamageOnSave" TEXT,
ADD COLUMN     "extraDamageType" TEXT;
