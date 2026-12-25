-- What a spell's damage does at the cast, on the row instead of by name; null keeps the reading by SRD name.
ALTER TABLE "spell_templates" ADD COLUMN "noCastDamage" BOOLEAN,
ADD COLUMN "damageAddsUp" BOOLEAN,
ADD COLUMN "scaledDamage" TEXT;
