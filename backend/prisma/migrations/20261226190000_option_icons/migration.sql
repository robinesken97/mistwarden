-- An administrator's pick of a species' or feat's symbol. Additive; null keeps the symbol the app gives it.
ALTER TABLE "SpeciesTemplate" ADD COLUMN "icon" TEXT;
ALTER TABLE "FeatTemplate" ADD COLUMN "icon" TEXT;
