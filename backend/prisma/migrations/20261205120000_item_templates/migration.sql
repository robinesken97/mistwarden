-- CreateTable
CREATE TABLE "ItemTemplate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'custom',
    "gameSystem" "GameSystem",
    "campaignId" TEXT,
    "createdById" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'gear',
    "subtype" TEXT,
    "rarity" TEXT,
    "requiresAttunement" BOOLEAN NOT NULL DEFAULT false,
    "attunementNote" TEXT,
    "costCp" INTEGER,
    "weightLb" DOUBLE PRECISION,
    "damage" TEXT,
    "properties" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "armorClass" TEXT,
    "strengthReq" INTEGER,
    "stealthDisadvantage" BOOLEAN NOT NULL DEFAULT false,
    "description" TEXT NOT NULL DEFAULT '',
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "baseItemId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ItemTemplate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ItemTemplate_campaignId_idx" ON "ItemTemplate"("campaignId");

-- CreateIndex
CREATE INDEX "ItemTemplate_source_idx" ON "ItemTemplate"("source");

-- CreateIndex
CREATE INDEX "ItemTemplate_name_idx" ON "ItemTemplate"("name");

-- CreateIndex
CREATE INDEX "ItemTemplate_createdById_idx" ON "ItemTemplate"("createdById");

-- CreateIndex
CREATE INDEX "ItemTemplate_baseItemId_idx" ON "ItemTemplate"("baseItemId");

-- CreateIndex
CREATE UNIQUE INDEX "ItemTemplate_campaignId_baseItemId_key" ON "ItemTemplate"("campaignId", "baseItemId");

-- AddForeignKey
ALTER TABLE "ItemTemplate" ADD CONSTRAINT "ItemTemplate_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "Campaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemTemplate" ADD CONSTRAINT "ItemTemplate_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ItemTemplate" ADD CONSTRAINT "ItemTemplate_baseItemId_fkey" FOREIGN KEY ("baseItemId") REFERENCES "ItemTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

