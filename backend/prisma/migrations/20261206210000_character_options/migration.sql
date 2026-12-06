-- Mistwarden (2026-12-06): the character-option library, species, backgrounds
-- and feats scoped as classes are (SRD, instance, campaign), for the builder.

-- CreateTable
CREATE TABLE "SpeciesTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'custom',
    "gameSystem" "GameSystem",
    "campaignId" TEXT,
    "createdById" TEXT,
    "data" JSONB NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "featureTexts" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SpeciesTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BackgroundTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'custom',
    "gameSystem" "GameSystem",
    "campaignId" TEXT,
    "createdById" TEXT,
    "data" JSONB NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "featureTexts" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BackgroundTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FeatTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'custom',
    "gameSystem" "GameSystem",
    "campaignId" TEXT,
    "createdById" TEXT,
    "data" JSONB NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "featureTexts" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeatTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SpeciesTemplate_campaignId_idx" ON "SpeciesTemplate"("campaignId");

-- CreateIndex
CREATE INDEX "SpeciesTemplate_source_idx" ON "SpeciesTemplate"("source");

-- CreateIndex
CREATE INDEX "SpeciesTemplate_name_idx" ON "SpeciesTemplate"("name");

-- CreateIndex
CREATE INDEX "SpeciesTemplate_createdById_idx" ON "SpeciesTemplate"("createdById");

-- CreateIndex
CREATE INDEX "BackgroundTemplate_campaignId_idx" ON "BackgroundTemplate"("campaignId");

-- CreateIndex
CREATE INDEX "BackgroundTemplate_source_idx" ON "BackgroundTemplate"("source");

-- CreateIndex
CREATE INDEX "BackgroundTemplate_name_idx" ON "BackgroundTemplate"("name");

-- CreateIndex
CREATE INDEX "BackgroundTemplate_createdById_idx" ON "BackgroundTemplate"("createdById");

-- CreateIndex
CREATE INDEX "FeatTemplate_campaignId_idx" ON "FeatTemplate"("campaignId");

-- CreateIndex
CREATE INDEX "FeatTemplate_source_idx" ON "FeatTemplate"("source");

-- CreateIndex
CREATE INDEX "FeatTemplate_name_idx" ON "FeatTemplate"("name");

-- CreateIndex
CREATE INDEX "FeatTemplate_createdById_idx" ON "FeatTemplate"("createdById");

-- AddForeignKey
ALTER TABLE "SpeciesTemplate" ADD CONSTRAINT "SpeciesTemplate_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpeciesTemplate" ADD CONSTRAINT "SpeciesTemplate_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BackgroundTemplate" ADD CONSTRAINT "BackgroundTemplate_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BackgroundTemplate" ADD CONSTRAINT "BackgroundTemplate_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeatTemplate" ADD CONSTRAINT "FeatTemplate_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FeatTemplate" ADD CONSTRAINT "FeatTemplate_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

