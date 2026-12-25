-- How hard a trap is to find and to disarm, and whether it is disarmed (services/trapDetection.ts). Additive: an existing trigger has no DC and is armed.
ALTER TABLE "MapArea" ADD COLUMN     "detectDc" INTEGER,
ADD COLUMN     "disableDc" INTEGER,
ADD COLUMN     "disabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "dispelDc" INTEGER,
ADD COLUMN     "magical" BOOLEAN;
