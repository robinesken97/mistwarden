/**
 * Who wrote a line of the admins' activity log, and what it changed, for the
 * Activity tab's Recent Admin Actions.
 */
import type { AdminSystemLog } from '@/types';

/** The names the Admin Panel gives the fields a line's changes can list; any other is shown as stored. */
const FIELD_LABELS: Record<string, string> = {
  globalAssetManager: 'Manage global assets',
  templateEditor: 'Edit all templates',
  email: 'Email',
  displayName: 'Display name',
  avatarUrl: 'Avatar',
  bio: 'Bio',
  instanceName: 'Server name',
  timezone: 'Timezone',
  allowRegistration: 'Allow Public Registration',
  requireAdminApproval: 'Require Admin Approval',
  inviteLinksCreateAccounts: 'Invitation links may create accounts',
  usersCreateCampaigns: 'Everyone can create campaigns',
  usersReadImportedTexts: 'Users read imported texts',
  themeId: 'Theme',
  fontId: 'Font',
  customThemeColors: 'Custom colours',
  customLogoUrl: 'Logo',
  customFaviconUrl: 'Favicon',
  customMascotUrl: 'Mascot',
};

function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return 'none';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  if (typeof value === 'string') return `"${value}"`;
  if (typeof value === 'number') return String(value);
  return JSON.stringify(value);
}

function isBeforeAndAfter(value: unknown): value is { from: unknown; to: unknown } {
  return typeof value === 'object' && value !== null && 'from' in value && 'to' in value;
}

/** A change that says only that the field changed, as the bio's does: the log keeps none of its text. */
function isChangedOnly(value: unknown): value is { changed: true } {
  return typeof value === 'object' && value !== null && (value as { changed?: unknown }).changed === true && !('from' in value);
}

/**
 * A line's changes in words. An account change and a settings change store
 * each field as `{ from, to }`, except a bio, which is stored as
 * `{ changed: true }` with none of its text. A settings change, and a bio
 * change, written by an earlier version stored the new value of every setting
 * sent and the bio's text before and after, and still read that way.
 */
export function changeLines(context: AdminSystemLog['context']): string[] {
  const changes = context?.changes;
  if (typeof changes !== 'object' || changes === null || Array.isArray(changes)) return [];
  return Object.entries(changes as Record<string, unknown>).map(([field, value]) => {
    const label = FIELD_LABELS[field] ?? field;
    if (isChangedOnly(value)) return `${label}: changed`;
    return isBeforeAndAfter(value)
      ? `${label}: was ${formatValue(value.from)}, now ${formatValue(value.to)}`
      : `${label}: now ${formatValue(value)}`;
  });
}
