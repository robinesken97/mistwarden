-- AlterTable
ALTER TABLE "Map" ADD COLUMN     "gridLinesHidden" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pictureHeight" DOUBLE PRECISION,
ADD COLUMN     "pictureWidth" DOUBLE PRECISION;
