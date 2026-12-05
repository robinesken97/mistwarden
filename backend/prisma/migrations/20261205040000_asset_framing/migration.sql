-- Mistwarden (2026-12-05): how a token picture sits in its circle. The
-- defaults show the whole picture, as every picture was shown before.
ALTER TABLE "Asset" ADD COLUMN "focusX" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
ADD COLUMN "focusY" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
ADD COLUMN "zoom" DOUBLE PRECISION NOT NULL DEFAULT 1;
