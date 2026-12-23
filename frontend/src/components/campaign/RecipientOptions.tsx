// Added for Mistwarden on 2026-12-23.
// The "Send to" list's options, for the Chat tab and the log's message box: everyone, the DM, the players in session,
// then the others. Keyed by user id: display names are not unique.

import { CampaignRole } from '@/types';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import type { WhisperTarget } from '@/utils/chatWhisper';

interface RecipientOptionsProps {
  /** Everyone but this user, sorted. */
  others: readonly WhisperTarget[];
  gmUserId: string | undefined;
  online: ReadonlySet<string>;
  /** A chosen member who has left: stays in the list, marked. */
  gone: { id: string; name: string } | null;
}

export default function RecipientOptions({ others, gmUserId, online, gone }: RecipientOptionsProps) {
  const gm = others.find((t) => t.userId === gmUserId);
  const players = others.filter((t) => t.userId !== gmUserId);
  const groups = [
    ['In session', players.filter((t) => online.has(t.userId))],
    ['Not in session', players.filter((t) => !online.has(t.userId))],
  ] as const;
  return (
    <>
      <option value="">Everyone</option>
      {gone && <option value={gone.id}>{gone.name} (no longer in the campaign)</option>}
      {/* The DM in a group the app names, which nothing a member writes can copy. */}
      {gm && (
        <optgroup label={online.has(gm.userId) ? CAMPAIGN_ROLE_SHORT[CampaignRole.GM] : `${CAMPAIGN_ROLE_SHORT[CampaignRole.GM]}, not in session`}>
          <option value={gm.userId}>{gm.label}</option>
        </optgroup>
      )}
      {groups.map(([label, members]) => members.length > 0 && (
        <optgroup key={label} label={label}>
          {members.map((t) => <option key={t.userId} value={t.userId}>{t.label}</option>)}
        </optgroup>
      ))}
    </>
  );
}
