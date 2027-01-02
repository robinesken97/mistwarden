-- Whether the use of the turn behind an event was taken back: what its moments set is over then (services/moments.ts).
ALTER TABLE "CombatEvent" ADD COLUMN "useTakenBack" BOOLEAN NOT NULL DEFAULT false;
