// Added for Mistwarden on 2026-12-13.
// Who may read which chat message and dice roll: the one rule the chat and dice history routes
// (routes/campaigns.ts) and the players' AI summary (services/playerAi.ts) share, so a summary
// can never hold a line the history would not show its asker.

import type { Prisma } from '@prisma/client';
import { UNKNOWN_CREATURE } from './tokenDisplayName';

/**
 * A whisper only to its sender and its recipient (the type marks it private and the recipient says who it is for;
 * one whose recipient's account was deleted stays its sender's alone), a system line for the GM alone (stored empty, its
 * words in `gmContent`: websocket/utils.ts sendSystemMessage) only to a GM, every other message to all.
 */
export const messagesVisibleTo = (userId: string, isGM = false): Prisma.MessageWhereInput => ({
  OR: [{ type: { not: 'WHISPER' } }, { userId }, { recipientId: userId }],
  ...(!isGM && { NOT: { type: 'SYSTEM', content: '' } }),
});

/**
 * A zone's damage roll on a creature only some players are sent (services/areaZones.ts zoneDamage) is stored secret with
 * the members it went to in its `breakdown`: `sentTo` (user ids) and, of those, `shapeOnly` (sent the creature as a shape,
 * so its name reads "Unknown creature"). No migration; the ids never leave the server (`withoutAudience`).
 */
export interface RollAudience { sentTo: string[]; shapeOnly: string[] }
const AUDIENCE_KEYS = ['sentTo', 'shapeOnly'] as const;

export function rollAudience(breakdown: unknown): RollAudience {
  const b = (breakdown && typeof breakdown === 'object' ? breakdown : {}) as Record<string, unknown>;
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  return { sentTo: ids(b.sentTo), shapeOnly: ids(b.shapeOnly) };
}

/** A breakdown without the audience, as every reader is sent it. */
export function withoutAudience<T>(breakdown: T): T {
  if (!breakdown || typeof breakdown !== 'object' || !AUDIENCE_KEYS.some((k) => k in breakdown)) return breakdown;
  const rest = { ...(breakdown as Record<string, unknown>) };
  for (const k of AUDIENCE_KEYS) delete rest[k];
  return rest as T;
}

/**
 * What a stored roll reads as to this viewer: a roll sent to members by sight is a public one to them, the roller included
 * (not their GM's audit view), and one they are sent as a shape names no creature and no roller (`anonymous`).
 */
export function rollAsSentTo(roll: { userId: string | null; secret: boolean; characterName: string | null; breakdown: unknown }, viewerId: string, isGM: boolean): { secret: boolean; characterName: string | null; anonymous: boolean } {
  const as = { secret: roll.secret, characterName: roll.characterName, anonymous: false };
  const { sentTo, shapeOnly } = rollAudience(roll.breakdown);
  if (isGM || !roll.secret || sentTo.length === 0) return as;
  const shape = roll.userId !== viewerId && shapeOnly.includes(viewerId);
  return { secret: false, characterName: shape ? UNKNOWN_CREATURE : roll.characterName, anonymous: shape };
}

/** A GM sees every roll, everyone else the public ones, their own secret ones and a zone's roll on a creature they were sent. */
export const rollsVisibleTo = (userId: string, isGM: boolean): Prisma.DiceRollWhereInput =>
  isGM ? {} : { OR: [{ secret: false }, { secret: true, userId }, { secret: true, breakdown: { path: ['sentTo'], array_contains: [userId] } }] };
