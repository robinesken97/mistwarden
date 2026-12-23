-- When each reader came to see a gallery picture, a campaign document or a shared lore note. No row is rewritten: what was shown before has no date.
ALTER TABLE "GalleryPicture" ADD COLUMN "shownAt" JSONB;
ALTER TABLE "CampaignDocument" ADD COLUMN "shownAt" JSONB;
ALTER TABLE "PersonalNote" ADD COLUMN "sharedAt" TIMESTAMP(3);
