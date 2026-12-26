-- The instance's encounter table, stored by an administrator: at most one row. None ships with the app.
CREATE TABLE "EncounterTable" (
    "id" TEXT NOT NULL DEFAULT 'instance',
    "table" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EncounterTable_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "EncounterTable_one_row" CHECK ("id" = 'instance')
);
