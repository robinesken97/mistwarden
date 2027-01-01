-- A new campaign places creatures at their stat block's size. Existing campaigns keep their setting.
ALTER TABLE "Campaign" ALTER COLUMN "useCreatureSize" SET DEFAULT true;
