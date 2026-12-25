-- How far a trap drops a creature (services/areaZones.ts zoneDamage). Additive: an existing trigger drops nobody.
ALTER TABLE "MapArea" ADD COLUMN     "fallFt" INTEGER;
