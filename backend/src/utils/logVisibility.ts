// Added for Mistwarden on 2026-12-13.
// Who may read which chat message and dice roll: the one rule the chat and dice history routes
// (routes/campaigns.ts) and the players' AI summary (services/playerAi.ts) share, so a summary
// can never hold a line the history would not show its asker.

import type { Prisma } from '@prisma/client';
import type { RollTerm } from './rules/effects/rollTerms';
import { UNKNOWN_CREATURE } from './tokenDisplayName';

/**
 * A whisper only to its sender and its recipient (the type marks it private and the recipient says who it is for;
 * one whose recipient's account was deleted stays its sender's alone), a system line for the GM alone (stored empty, its
 * words in `gmContent`: websocket/utils.ts sendSystemMessage) only to a GM, a line said for a sheet not every member reads
 * (stored empty too, services/chat.ts) to the GMs and the members `sentTo` in its metadata lists, every other message to all.
 */
export const messagesVisibleTo = (userId: string, isGM = false): Prisma.MessageWhereInput => ({
  OR: [{ type: { not: 'WHISPER' } }, { userId }, { recipientId: userId }],
  ...(!isGM && { AND: [{ OR: [{ content: { not: '' } }, { metadata: { path: ['sentTo'], array_contains: [userId] } }] }] }),
});

/**
 * Since when this member reads the campaign's chat and rolls: from joining it, where the campaign does not show older
 * messages to new players. Null for a GM, who reads everything.
 */
export const historyFrom = (member: { role?: string; joinedAt?: Date } | undefined, showOlderMessages: boolean): Date | null =>
  (member?.role === 'GM' || showOlderMessages ? null : member?.joinedAt ?? null);

/** The messages since then, and of the older ones what the member wrote or was whispered: one who left and came back keeps theirs. */
export const messagesSince = (userId: string, from: Date | null): Prisma.MessageWhereInput =>
  (from ? { OR: [{ createdAt: { gte: from } }, { userId }, { recipientId: userId }] } : {});

/** The rolls since then, and the member's own older ones; none from before the history was last cleared. */
export const rollsSince = (userId: string, cleared: Date | null | undefined, from: Date | null): Prisma.DiceRollWhereInput => ({
  ...(cleared && { rolledAt: { gt: cleared } }),
  ...(from && { AND: [{ OR: [{ rolledAt: { gte: from } }, { userId }] }] }),
});

/** The combat events since then, and the older ones the member rolled in. */
export const eventsSince = (userId: string, from: Date | null): Prisma.CombatEventWhereInput =>
  (from ? { OR: [{ createdAt: { gte: from } }, { rolls: { some: { userId } } }] } : {});

/**
 * A zone's damage roll on a creature only some players are sent (services/areaZones.ts zoneDamage) is stored secret with
 * the members it went to in its `breakdown`: `sentTo` (user ids) and, of those, `shapeOnly` (sent the creature as a shape,
 * so its name reads "Unknown creature"). No migration; the ids never leave the server (`withoutAudience`).
 */
export interface RollAudience { sentTo: string[]; shapeOnly: string[] }
const AUDIENCE_KEYS = ['ofCast', 'sheet', 'sentTo', 'shapeOnly', 'namedTo', 'alsoNames', 'attackRollId', 'critical', 'critMin', 'fight', 'terms'] as const;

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
 * A roll made for a creature (services/dice.ts) that some member is not sent by name when it is rolled is stored with
 * `namedTo` in its `breakdown`: the members (GMs aside) the map sent that token whole then, as a combat event judges its
 * actor (services/combatEventView.ts: tokenPublicName, and "is this token sent to this reader"). Every other member
 * reads it as "Unknown creature", with that name taken out of its purpose and label too; the roller and the GMs read it
 * as stored. A roll without the key (every member was sent the creature, or no rule applies) is read as stored.
 */
export function rollNamedTo(breakdown: unknown): string[] | null {
  const b = (breakdown && typeof breakdown === 'object' ? breakdown : {}) as Record<string, unknown>;
  return Array.isArray(b.namedTo) ? b.namedTo.filter((x): x is string => typeof x === 'string') : null;
}

/** Whether this viewer reads the roll's creature as "Unknown creature" (rollNamedTo). */
export function unnamedTo(roll: { userId: string | null; breakdown: unknown }, viewerId: string | undefined, isGM: boolean): boolean {
  const named = rollNamedTo(roll.breakdown);
  return !!named && !isGM && (!viewerId || (viewerId !== roll.userId && !named.includes(viewerId)));
}

/** The fight a roll was made in, as stored (services/rollFight.ts): `toldTurn` is each member's name for whose turn it is, `toldToken` who is told the token that rolled. */
export interface StoredFight {
  round: number;
  /** As in front of the table; `realName` where that hides the token's own. Null for no turn, or a token gone. */
  turn: { tokenId: string; name: string; realName?: string } | null;
  toldTurn: Record<string, string>;
  tokenId?: string;
  toldToken?: string[];
}

/** What a roll keeps in its `breakdown` beside the dice (services/dice.ts). Absent on a roll from before 2026-12-22. */
export interface StoredRollFacts {
  /** A damage roll's: the attack roll it is the damage of. */
  attackRollId?: string;
  /** An attack roll that is a critical hit, and the lowest d20 that is one where a feature says less than 20. */
  critical?: true;
  critMin?: number;
  fight?: StoredFight;
  /** What its flat bonus is made of (rules/effects/rollTerms.ts). */
  terms?: RollTerm[];
}

/** The same as one member is sent it, live (`dice.rolled`) and from the history, beside the breakdown and never in it. */
export interface RollFacts {
  attackRollId?: string;
  critical?: true;
  /** GMs and the roller only: it tells a feature of the creature. */
  critMin?: number;
  /** GMs and the roller only: they name the creature's items, features and effects. */
  terms?: RollTerm[];
  /** `turn` is null where the turn order names nobody to this member; `realName` goes to GMs only. */
  fight?: { round: number; turn: { tokenId: string; name: string; realName?: string } | null; tokenId?: string };
}

export function rollFactsSentTo(roll: { userId: string | null; breakdown: unknown }, viewerId: string | undefined, isGM: boolean): RollFacts {
  const { attackRollId, critical, critMin, fight, terms } = (roll.breakdown && typeof roll.breakdown === 'object' ? roll.breakdown : {}) as StoredRollFacts;
  const own = isGM || (!!viewerId && viewerId === roll.userId);
  const facts: RollFacts = {
    ...(attackRollId && { attackRollId }),
    ...(critical && { critical }),
    ...(critMin && own && { critMin }),
    ...(terms && own && { terms }),
  };
  if (!fight) return facts;
  const told = viewerId !== undefined && Object.hasOwn(fight.toldTurn, viewerId) ? fight.toldTurn[viewerId] : undefined;
  const turn = isGM ? fight.turn : fight.turn && told !== undefined ? { tokenId: fight.turn.tokenId, name: told } : null;
  const token = fight.tokenId && (isGM || (!!viewerId && !!fight.toldToken?.includes(viewerId))) ? { tokenId: fight.tokenId } : {};
  return { ...facts, fight: { round: fight.round, turn, ...token } };
}

/** A letter, digit or underscore in any script: what a name must not touch on either side to count as a whole word. */
const WORD_CHAR = '[\\p{L}\\p{N}\\p{M}_]';
const asPattern = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A roll's words with these names taken out: the creature as "Unknown creature", and each name out of purpose and label
 * as a whole word, in any case, the longest first. A name under three letters is left in: it would take out ordinary words.
 * `as` is what the creature is called instead; a name that is part of it is no secret and is left in too.
 */
export function withoutNames<T extends { characterName: string | null; purpose: string | null; label: string | null }>(roll: T, names: ReadonlyArray<string | null | undefined>, as: string = UNKNOWN_CREATURE): T {
  const kept = [...new Set(names.flatMap((n) => (n && [...n.trim()].length >= 3 && !as.includes(n.trim()) ? [n.trim()] : [])))].sort((a, b) => b.length - a.length);
  const patterns = kept.map((n) => new RegExp(`(?<!${WORD_CHAR})${asPattern(n)}(?!${WORD_CHAR})`, 'giu'));
  const out = (text: string | null) => (text ? patterns.reduce((t, p) => t.replace(p, () => as), text) : text);
  return { ...roll, characterName: as, purpose: out(roll.purpose), label: out(roll.label) };
}

/** Words that tell who a roll's creature is (a combat roll's weapon, services/dice.ts `alsoNames`): taken out where its name is. */
const rollAlsoNames = (breakdown: unknown): string[] => {
  const words = (breakdown as { alsoNames?: unknown } | null)?.alsoNames;
  return Array.isArray(words) ? words.filter((w): w is string => typeof w === 'string') : [];
};

/**
 * What a roll from a sheet some member may not read whole keeps in its breakdown (services/dice.ts): the sheet's name, and
 * the purpose and label as such a member reads them, without that name and without its features', and what each member was
 * told the creature is called then, under their user id (`names`; a member who joined later reads the roll's own name).
 * The last three are absent before 2026-12-22.
 */
export const rollSheet = (breakdown: unknown) =>
  (breakdown as { sheet?: { characterId: string; name: string | null; purpose?: string | null; label?: string | null; names?: Record<string, string> } } | null)?.sheet;

/**
 * What a stored roll reads as to this viewer: a roll sent to members by sight is a public one to them, the roller included
 * (not their GM's audit view), and one they are sent as a shape names no creature and no roller (`anonymous`). A roll
 * whose creature they are not sent by name (rollNamedTo) names it "Unknown creature", in its purpose and label too
 * (`unnamed`). `readsSheet`: whether they may read the sheet it was made from whole (rollSheet), where it has one.
 */
export function rollAsSentTo(
  roll: { userId: string | null; secret: boolean; characterName: string | null; breakdown: unknown; purpose?: string | null; label?: string | null },
  viewerId: string,
  isGM: boolean,
  readsSheet = false,
): { secret: boolean; characterName: string | null; anonymous: boolean; unnamed: boolean; purpose: string | null; label: string | null } {
  const sheet = rollSheet(roll.breakdown);
  const own = { characterName: roll.characterName, purpose: roll.purpose ?? null, label: roll.label ?? null };
  // The words hold the roll's own name for the creature: each member reads there what they were told it is called.
  const called = sheet?.names && Object.hasOwn(sheet.names, viewerId) ? sheet.names[viewerId] : roll.characterName;
  const words = !sheet ? own
    : isGM || readsSheet ? { ...own, characterName: sheet.name }
    : { ...withoutNames({ ...own, purpose: sheet.purpose ?? own.purpose, label: sheet.label ?? own.label }, [sheet.name, roll.characterName], called ?? undefined), characterName: called };
  const unnamed = unnamedTo(roll, viewerId, isGM);
  const told = unnamed ? withoutNames(words, [roll.characterName, sheet?.name, ...rollAlsoNames(roll.breakdown)]) : words;
  const as = { secret: roll.secret, ...told, anonymous: false, unnamed };
  const { sentTo, shapeOnly } = rollAudience(roll.breakdown);
  if (isGM || !roll.secret || sentTo.length === 0) return as;
  const shape = roll.userId !== viewerId && shapeOnly.includes(viewerId);
  return { ...as, secret: false, characterName: shape ? UNKNOWN_CREATURE : as.characterName, anonymous: shape };
}

/** A GM sees every roll, everyone else the public ones, their own secret ones and a zone's roll on a creature they were sent. */
export const rollsVisibleTo = (userId: string, isGM: boolean): Prisma.DiceRollWhereInput =>
  isGM ? {} : { OR: [{ secret: false }, { secret: true, userId }, { secret: true, breakdown: { path: ['sentTo'], array_contains: [userId] } }] };
