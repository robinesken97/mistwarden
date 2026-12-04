-- Mistwarden (2026-12-04): an instance still named CozyVTT, the default before
-- 20261124120000_mistwarden_defaults, is named Mistwarden. A name the admin
-- chose is left as it is.
UPDATE "SystemSettings" SET "instanceName" = 'Mistwarden' WHERE "instanceName" = 'CozyVTT';
