-- The condition an area's failed save gives (services/areaConditions.ts). Additive: an existing area has none.
ALTER TABLE "MapArea" ADD COLUMN     "condition" TEXT,
ADD COLUMN     "conditionLasts" TEXT,
ADD COLUMN     "conditionRounds" INTEGER,
ADD COLUMN     "conditionSave" TEXT;
