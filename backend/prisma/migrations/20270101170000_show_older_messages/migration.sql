-- Whether a member who is not the DM reads chat and rolls from before they joined. On for the campaigns that exist already, whose
-- members keep what they read today; off for new ones.
-- One statement, so a failure undoes all of it: Prisma runs and commits each statement of a file on its own.
DO $migration$ BEGIN

ALTER TABLE "Campaign" ADD COLUMN     "showOlderMessages" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Campaign" ALTER COLUMN "showOlderMessages" SET DEFAULT false;

END $migration$;
