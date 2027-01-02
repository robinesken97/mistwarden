-- Mistwarden, 2027-01-01: whether every signed-in user may create a campaign. On, as before.

-- AlterTable
ALTER TABLE "SystemSettings" ADD COLUMN "usersCreateCampaigns" BOOLEAN NOT NULL DEFAULT true;
