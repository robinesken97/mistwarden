-- The players a hidden campaign document is shown to all the same. No row is rewritten: an empty list with "hidden" is nobody, without it everyone.
ALTER TABLE "CampaignDocument" ADD COLUMN "shownTo" TEXT[] DEFAULT ARRAY[]::TEXT[];
