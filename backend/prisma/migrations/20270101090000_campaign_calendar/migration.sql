-- The campaign's in-game date; none until the DM starts a calendar.
ALTER TABLE "Campaign" ADD COLUMN "calendar" JSONB;
