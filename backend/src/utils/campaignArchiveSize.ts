/**
 * The largest campaign archive this server makes or takes.
 *
 * One number for both directions, so an export this server agrees to make is
 * one it, or another server on the defaults, will import. The import upload
 * is capped at it (routes/campaigns.ts), the startup warning sizes the proxy
 * for it (utils/proxyLimits.ts), and the bundled nginx's import location
 * allows a little more (a test compares the two).
 */
import { prisma } from '../config/database';
import { positiveIntegerFromEnv } from '../config/env';

/** The stored setting's default (the column default), which counts as "not lowered". */
const SETTING_DEFAULT_BYTES = 500 * 1024 * 1024;

/**
 * The import upload's own cap: `CAMPAIGN_ARCHIVE_MAX_MB`, 500 MB by default.
 * The setting below can lower the limit, not raise it. Above 500 MB the
 * bundled nginx's import locations (512M in nginx/locations.conf) must be
 * raised too, or a backup this server makes cannot be imported through it.
 */
export const CAMPAIGN_ARCHIVE_MAX_BYTES = positiveIntegerFromEnv('CAMPAIGN_ARCHIVE_MAX_MB', 500) * 1024 * 1024;

/**
 * The archive limit in force: the instance's `campaignExportSizeLimit`
 * setting when it was lowered below its 500 MB default (it has no control in
 * the admin panel), else `CAMPAIGN_ARCHIVE_MAX_BYTES`; never more than the
 * upload accepts.
 */
export async function getCampaignArchiveSizeLimit(): Promise<number> {
  const settings = await prisma.systemSettings.findFirst();
  const stored = settings?.campaignExportSizeLimit;
  const lowered = stored !== undefined && stored < SETTING_DEFAULT_BYTES ? stored : CAMPAIGN_ARCHIVE_MAX_BYTES;
  return Math.min(lowered, CAMPAIGN_ARCHIVE_MAX_BYTES);
}

/** A size in whole megabytes, for a message. */
export function megabytes(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}
