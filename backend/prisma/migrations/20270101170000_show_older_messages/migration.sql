-- Whether a member who is not the DM reads chat and rolls from before they joined. On for the campaigns that exist already, whose
-- members keep what they read today; off for new ones.
ALTER TABLE "Campaign" ADD COLUMN     "showOlderMessages" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "Campaign" ALTER COLUMN "showOlderMessages" SET DEFAULT false;
