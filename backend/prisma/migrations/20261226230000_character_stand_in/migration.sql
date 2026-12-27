CREATE TABLE "CharacterStandIn" (
    "characterId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CharacterStandIn_pkey" PRIMARY KEY ("characterId")
);

CREATE INDEX "CharacterStandIn_campaignId_idx" ON "CharacterStandIn"("campaignId");

ALTER TABLE "CharacterStandIn" ADD CONSTRAINT "CharacterStandIn_characterId_fkey" FOREIGN KEY ("characterId") REFERENCES "Character"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CharacterStandIn" ADD CONSTRAINT "CharacterStandIn_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CharacterStandIn" ADD CONSTRAINT "CharacterStandIn_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
