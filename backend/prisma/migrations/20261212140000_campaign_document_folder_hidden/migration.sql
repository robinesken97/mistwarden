-- The Documents tab's folders and its Hidden state, on the campaign-document link.
ALTER TABLE "CampaignDocument" ADD COLUMN "folder" TEXT,
ADD COLUMN "hidden" BOOLEAN NOT NULL DEFAULT false;
