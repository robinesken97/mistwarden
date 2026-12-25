-- The instance's random tables, stored by an administrator under a library source.
CREATE TABLE "LibraryTable" (
    "id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "die" TEXT NOT NULL,
    "rows" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LibraryTable_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LibraryTable_source_key_key" ON "LibraryTable"("source", "key");
