-- Mistwarden (2026-12-06): the class library, classes and subclasses scoped
-- as spells are (SRD, instance, campaign), for the level-up assistant.

-- CreateTable
CREATE TABLE "ClassTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'custom',
    "gameSystem" "GameSystem",
    "campaignId" TEXT,
    "createdById" TEXT,
    "progression" JSONB NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "featureTexts" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClassTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubclassTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "className" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'custom',
    "gameSystem" "GameSystem",
    "campaignId" TEXT,
    "createdById" TEXT,
    "progression" JSONB NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "featureTexts" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SubclassTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClassTemplate_campaignId_idx" ON "ClassTemplate"("campaignId");

-- CreateIndex
CREATE INDEX "ClassTemplate_source_idx" ON "ClassTemplate"("source");

-- CreateIndex
CREATE INDEX "ClassTemplate_name_idx" ON "ClassTemplate"("name");

-- CreateIndex
CREATE INDEX "ClassTemplate_createdById_idx" ON "ClassTemplate"("createdById");

-- CreateIndex
CREATE INDEX "SubclassTemplate_campaignId_idx" ON "SubclassTemplate"("campaignId");

-- CreateIndex
CREATE INDEX "SubclassTemplate_source_idx" ON "SubclassTemplate"("source");

-- CreateIndex
CREATE INDEX "SubclassTemplate_className_idx" ON "SubclassTemplate"("className");

-- CreateIndex
CREATE INDEX "SubclassTemplate_createdById_idx" ON "SubclassTemplate"("createdById");

-- AddForeignKey
ALTER TABLE "ClassTemplate" ADD CONSTRAINT "ClassTemplate_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- AddForeignKey
ALTER TABLE "ClassTemplate" ADD CONSTRAINT "ClassTemplate_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubclassTemplate" ADD CONSTRAINT "SubclassTemplate_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubclassTemplate" ADD CONSTRAINT "SubclassTemplate_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

