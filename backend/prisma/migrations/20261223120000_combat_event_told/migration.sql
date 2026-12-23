-- What each member who is no GM was sent of a combat event, by user id. No row is rewritten: null on every event from before.
ALTER TABLE "CombatEvent" ADD COLUMN "told" JSONB;
