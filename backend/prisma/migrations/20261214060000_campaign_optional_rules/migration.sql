-- Mistwarden (2026-12-14): per-campaign switches for optional and variant rules (cover, flanking, feats, multiclassing).
-- Empty for every campaign: a rule left out has its default (utils/rules/optionalRules.ts).

-- AlterTable
ALTER TABLE "Campaign" ADD COLUMN "optionalRules" JSONB NOT NULL DEFAULT '{}';
