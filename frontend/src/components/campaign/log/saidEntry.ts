// Added for Mistwarden on 2026-12-23.
/** A chat message as the log's block (model.ts): who said it to whom, and where it is on its way. */

import { CampaignRole, MessageType, type CampaignMembership, type Character, type Message } from '@/types';
import { CAMPAIGN_ROLE_SHORT } from '@/utils/campaignRoles';
import { isPending, whisperOf } from '@/utils/chatMessages';
import type { WhisperTarget } from '@/utils/chatWhisper';
import type { LogSaid } from './model';

export const DM = CAMPAIGN_ROLE_SHORT[CampaignRole.GM];
const sameAs = (name: string) => name.trim().toLowerCase();

/**
 * The name each player speaks under: their character's. Where another member goes by that name too, or it reads as the DM's, it would tell
 * nobody apart, and the player's own label (utils/chatWhisper.ts) stands instead, as for a member without a character.
 */
export function speakerNames(memberships: readonly CampaignMembership[], characters: readonly Character[], targets: ReadonlyMap<string, WhisperTarget>): Map<string, string> {
  const played = new Map(memberships.map((m) => {
    const id = m.role === CampaignRole.PLAYER && m.characterIds.find((c) => characters.some((o) => o.id === c && o.userId === m.userId));
    return [m.userId, characters.find((c) => c.id === id)?.name.trim() ?? ''] as const;
  }));
  const taken = (name: string, by: string) => sameAs(name) === sameAs(DM)
    || memberships.some(({ userId }) => userId !== by && [played.get(userId) ?? '', targets.get(userId)?.label ?? ''].some((n) => sameAs(n) === sameAs(name)));
  return new Map([...played].map(([userId, name]) => [userId, name && !taken(name, userId) ? name : targets.get(userId)?.label ?? '']));
}

export interface SaidContext {
  viewerId: string | undefined;
  /** The members who are DM now, for a whisper: what was said to all says it by its type. */
  dmIds: ReadonlySet<string>;
  names: ReadonlyMap<string, string>;
  targets: ReadonlyMap<string, WhisperTarget>;
  /** Why a message was not sent, by its pending id. */
  notSent: Readonly<Record<string, string>>;
}

export function saidEntry(key: string, message: Message, { viewerId, dmIds, names, targets, notSent }: SaidContext): LogSaid {
  const { id, userId, createdAt: at, content: text } = message;
  if (message.type === MessageType.SYSTEM) return { kind: 'system', key, at, text };
  const found = whisperOf(message, viewerId, targets);
  // The other one, where that is the DM: by the role, never by the account's name.
  const peerId = userId === viewerId ? message.recipientId : userId;
  const whisper = found && peerId && dmIds.has(peerId) ? { ...found, peer: DM } : found;
  const dm = whisper ? userId !== null && dmIds.has(userId) : message.type === MessageType.GM;
  // A sheet's line stands under that sheet's name; one stored before the server said it, under its player's.
  const sheetName = message.metadata?.sheetName;
  return {
    kind: 'message', key, at, text, dm, whisper, message,
    name: dm ? DM : (typeof sheetName === 'string' && sheetName) || (userId && names.get(userId)) || message.user?.displayName || 'A deleted account',
    own: userId !== null && userId === viewerId,
    state: !isPending(message) ? { kind: 'sent' } : id in notSent ? { kind: 'notSent', reason: notSent[id] } : { kind: 'sending' },
  };
}
