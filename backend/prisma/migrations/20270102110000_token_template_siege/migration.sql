-- A saved token keeps what an object is made of and the siege weapon it is.
ALTER TABLE "TokenTemplate" ADD COLUMN "object" JSONB,
ADD COLUMN "siege" JSONB;
