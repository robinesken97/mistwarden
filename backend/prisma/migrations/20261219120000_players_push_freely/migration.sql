-- A house rule: players may push or pull a creature without a spell or a shove that grants it (P8). Off by default.
ALTER TABLE "Campaign" ADD COLUMN     "playersPushFreely" BOOLEAN NOT NULL DEFAULT false;
