// Added for Mistwarden on 2026-12-26.
/**
 * Whose side a creature is on, as the server knows it: the one answer (utils/rules/effects/aura.ts sideOf) for auras, features, hiding,
 * surprise, opportunity attacks, reactions, allies beside a target and for whom invisibility hides a creature from.
 */

import type { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { sideKnown, sideOf, type Side } from '../utils/rules/effects/aura';
import { isInvisibleToken } from '../utils/tokenMask';
import type { Token } from '../websocket/shared';
import { playsToken } from '../utils/standIns';

type Db = Prisma.TransactionClient | typeof prisma;

/**
 * Of these sheets, the ids of those that are a player's character (Character.npc false). One not marked yet (null) goes by its owner:
 * a character where a PLAYER member owns it, so a sheet of the GM's is an NPC's. `npc` is read where left out; it is the mark of the
 * sheet's own campaign: one gone from the database, or now in another campaign, is judged unmarked.
 */
export async function characterSheets(campaignId: string, sheets: ReadonlyArray<{ id: string; userId: string; npc?: boolean | null }>, db: Db = prisma): Promise<Set<string>> {
  const unread = sheets.filter((s) => s.npc === undefined).map((s) => s.id);
  const stored = new Map(
    unread.length === 0 ? [] : (await db.character.findMany({ where: { id: { in: unread }, campaignId }, select: { id: true, npc: true } })).map((c) => [c.id, c.npc] as const),
  );
  const markOf = (s: { id: string; npc?: boolean | null }) => (s.npc === undefined ? stored.get(s.id) ?? null : s.npc);
  const owners = [...new Set(sheets.filter((s) => markOf(s) === null).map((s) => s.userId))];
  const players = new Set(
    owners.length === 0 ? [] : (await db.campaignMembership.findMany({ where: { campaignId, userId: { in: owners }, role: 'PLAYER' }, select: { userId: true } })).map((m) => m.userId),
  );
  return new Set(sheets.filter((s) => { const npc = markOf(s); return npc === null ? players.has(s.userId) : !npc; }).map((s) => s.id));
}

/** The side of each of these tokens, by id; none for an object on no side. A token bound to a sheet that is not in the campaign counts as an NPC's. */
export async function sidesOf(campaignId: string, tokens: readonly Token[], db: Db = prisma): Promise<Map<string, Side>> {
  const ids = [...new Set(tokens.flatMap((t) => (t.characterId ? [t.characterId] : [])))];
  const holders = [...new Set(tokens.flatMap((t) => (t.controlledBy ? [t.controlledBy] : [])))];
  const players = holders.length > 0 ? await db.campaignMembership.findMany({ where: { campaignId, role: 'PLAYER', userId: { in: holders } }, select: { userId: true } }) : [];
  const sheets = ids.length > 0 ? await db.character.findMany({ where: { campaignId, id: { in: ids } }, select: { id: true, userId: true, npc: true } }) : [];
  const [playing, characters] = [new Set(players.map((p) => p.userId)), await characterSheets(campaignId, sheets, db)];
  return new Map(tokens.flatMap((t) => {
    const side = sideOf(t, { played: !!t.controlledBy && playing.has(t.controlledBy), npc: !!t.characterId && !characters.has(t.characterId) });
    return side ? [[t.id, side] as const] : [];
  }));
}

/** Of these tokens, the party's characters: a player's, or a creature a player controls. A creature that is only friendly is none. */
export async function partyCharacters(campaignId: string, tokens: readonly Token[]): Promise<Set<string>> {
  const creatures = tokens.filter((t) => t.type !== 'object');
  // Without its disposition a token is the party's only as a character's or a player's.
  const [sides, own] = await Promise.all([sidesOf(campaignId, creatures), sidesOf(campaignId, creatures.map((t) => ({ ...t, disposition: undefined })))]);
  return new Set(creatures.filter((t) => sides.get(t.id) === 'party' && own.get(t.id) === 'party').map((t) => t.id));
}

/** The sides that who is sent a token hangs on: those of invisible creatures whose token does not say it. Mostly none, and nothing is read. */
export async function sidesForSight(campaignId: () => Promise<string | undefined>, tokens: readonly Token[], db: Db = prisma): Promise<Map<string, Side>> {
  const asked = tokens.filter((t) => isInvisibleToken(t) && sideKnown(t) === null);
  const id = asked.length > 0 ? await campaignId() : undefined;
  return id ? sidesOf(id, asked, db) : new Map();
}

/**
 * Of these sides, those the page of the player `userId` works with as well (frontend utils/tokenSides.ts): what the token says, and a
 * player's character, whose sheet every member reads. Whether any other sheet is an NPC's it is not told, nor anything of an obscured
 * creature but its own or one the GM showed that player, so what a player learns of must not follow it.
 */
export const sidesKnownTo = (userId: string, tokens: readonly Token[], sides: ReadonlyMap<string, Side>): Map<string, Side> =>
  new Map(tokens.flatMap((t) => {
    const side = sides.get(t.id);
    if (!side || (t.obscured === true && !playsToken(userId, t) && !t.revealedTo?.includes(userId))) return [];
    return sideKnown(t) !== null || (side === 'party' && !!t.characterId) ? [[t.id, side] as const] : [];
  }));
