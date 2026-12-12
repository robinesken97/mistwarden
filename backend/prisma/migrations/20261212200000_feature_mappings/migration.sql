-- Mistwarden (2026-12-12): an instance's own feature and item mappings, keyed by kind, owner and name.

-- CreateTable
CREATE TABLE "FeatureMapping" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "owner" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "source" TEXT,
    "mapping" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FeatureMapping_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "FeatureMapping_kind_owner_name_key" ON "FeatureMapping"("kind", "owner", "name");
