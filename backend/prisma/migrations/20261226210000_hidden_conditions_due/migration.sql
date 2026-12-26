-- Hidden effects in force from before a creature's conditions were marked as the DM's alone (services/effectConditions.ts
-- markConditionsHiddenBefore): each is marked once, at the next start. Additive; an effect hidden from now on is marked at once.
ALTER TABLE "ActiveEffect" ADD COLUMN "conditionsDue" BOOLEAN NOT NULL DEFAULT false;
UPDATE "ActiveEffect" SET "conditionsDue" = true WHERE "hidden" AND NOT "pending";
