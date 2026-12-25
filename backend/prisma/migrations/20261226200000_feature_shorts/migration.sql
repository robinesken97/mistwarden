-- A feature's own short line, by the feature's name, beside its text in "featureTexts". Additive; an entry without one keeps '{}'.
ALTER TABLE "ClassTemplate" ADD COLUMN "shorts" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "SubclassTemplate" ADD COLUMN "shorts" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "SpeciesTemplate" ADD COLUMN "shorts" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "BackgroundTemplate" ADD COLUMN "shorts" JSONB NOT NULL DEFAULT '{}';
ALTER TABLE "FeatTemplate" ADD COLUMN "shorts" JSONB NOT NULL DEFAULT '{}';
