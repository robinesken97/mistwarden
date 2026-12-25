-- The DM's reminders of their own rules (services/eventPrompts.ts). Additive: an existing campaign has none.
ALTER TABLE "Campaign" ADD COLUMN     "eventPrompts" JSONB NOT NULL DEFAULT '[]';
