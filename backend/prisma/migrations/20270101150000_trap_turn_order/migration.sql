-- A trap with a place of its own in the initiative order (services/trapTurns.ts): { initiative, actions }. Null, as for every
-- trap there is: it acts only when it is set off.
ALTER TABLE "MapArea" ADD COLUMN "turnOrder" JSONB;
