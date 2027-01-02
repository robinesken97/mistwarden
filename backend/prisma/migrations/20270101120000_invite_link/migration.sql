-- Mistwarden, 2027-01-01: one invitation link for each campaign, the members a
-- DM removed (whom a link does not let back in), and whether a link may create
-- an account while public registration is off. An invitation made for an account
-- that came by the link and waits for approval is marked, since it holds a place.
-- One statement, so a failure undoes all of it: Prisma runs and commits each statement of a file on its own.
DO $migration$ BEGIN

-- AlterTable
ALTER TABLE "SystemSettings" ADD COLUMN "inviteLinksCreateAccounts" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "CampaignInvitation" ADD COLUMN "viaLink" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "CampaignInviteLink" (
    "campaignId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "maxUses" INTEGER NOT NULL,
    "uses" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "CampaignInviteLink_pkey" PRIMARY KEY ("campaignId")
);

-- CreateTable
CREATE TABLE "CampaignRemoval" (
    "campaignId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "removedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CampaignRemoval_pkey" PRIMARY KEY ("campaignId","userId")
);

-- CreateIndex
CREATE UNIQUE INDEX "CampaignInviteLink_tokenHash_key" ON "CampaignInviteLink"("tokenHash");

-- CreateIndex
CREATE INDEX "CampaignRemoval_userId_idx" ON "CampaignRemoval"("userId");

-- AddForeignKey
ALTER TABLE "CampaignInviteLink" ADD CONSTRAINT "CampaignInviteLink_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignRemoval" ADD CONSTRAINT "CampaignRemoval_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CampaignRemoval" ADD CONSTRAINT "CampaignRemoval_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

END $migration$;
