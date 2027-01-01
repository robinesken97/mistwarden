-- Whether a member who is not the DM reads chat and rolls from before they joined. Off, also for campaigns made before.
ALTER TABLE "Campaign" ADD COLUMN     "showOlderMessages" BOOLEAN NOT NULL DEFAULT false;
