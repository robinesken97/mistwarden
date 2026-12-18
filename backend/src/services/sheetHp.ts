// Added for Mistwarden on 2026-12-18.
// ============================================
// Who may read a character sheet, and its hit points, and the sends that follow.
//
// Whole: the GM, the sheet's owner, and every member for a sheet a player owns
// (a PC). Anyone else gets nothing of an NPC sheet (no `character.updated`, a
// 404 for its GET, not in the roster or the campaign's list) but its hit
// points, as below (Mistwarden, 2026-12-18, L3).
//
// Hit points:
// The GM always; the sheet's owner always; every member for a sheet a player
// owns (a PC: the table sees each other's). A sheet with no player owner (an
// NPC or creature the GM keeps) goes to a non-GM only where the token rule
// already sends them the hit points of a token bound to it (sentTokenHp in
// services/effects.ts: its controller, or everyone once the GM turns the bar
// on). A bound token keeps no hit points of its own (`hp` null, damage.ts
// sends a hit on one to the sheet), so the token cannot carry them instead.
//
// "Hit points" are the current, maximum and temporary hit points, the death
// saves and the hit dice. A reader the rule keeps them from is sent no
// `character.hp.updated` and no `deathSave.result` at all (a numberless event
// would still say the creature was hit).
// ============================================

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import type { AuthenticatedFields } from '../websocket/auth';
import { campaignSockets, stillInCampaign } from '../websocket/utils';
import { seenBy, sentTokenHp, type Seen } from './effects';
import { extractCharacterHp } from '../utils/characterHp';
import { readJsonObject } from '../utils/prisma-json';
import { sheetAsRead } from '../legacy/sheetConversion';

/** Who reads: a socket's or a request's user and campaign role. */
export interface HpReader { userId?: string; role?: string }
/** A sheet as the rule reads it: its id and its owner. */
export interface HpSheet { id: string; userId: string }

/** Whether `reader` may read `sheet`'s hit points; built by sheetHpRule for the sheets and readers given to it. */
export type SheetHpRule = (reader: HpReader, sheet: HpSheet) => boolean;

/** What `reader` may know of `sheet`, read once by sheetReadRule. */
export interface SheetReadRule {
  /** The whole sheet: the GM, its owner, and every member for a PC. */
  whole: SheetHpRule;
  /** Its hit points, death saves and hit dice: `whole`, or a token bound to it is sent to them with its hit points. */
  hp: SheetHpRule;
  /** `whole`, or a token bound to it is sent to them (seenBy), so a change to its tokens is theirs to see. */
  seen: SheetHpRule;
}

/**
 * The rule for these sheets and readers in the campaign, read once: whose
 * sheets are PCs (the owner a PLAYER member, as sendHpUpdated always judged
 * it), and, only where a non-GM asks about an NPC sheet they do not own, what
 * the map sends them (seenBy). A non-GM who is not the owner gets nothing of
 * an NPC sheet but its hit points, and those only where `hp` holds.
 */
export async function sheetReadRule(campaignId: string, sheets: readonly HpSheet[], readers: readonly HpReader[]): Promise<SheetReadRule> {
  const owners = [...new Set(sheets.map((s) => s.userId))];
  const pcOwners = new Set(
    owners.length === 0
      ? []
      : (await prisma.campaignMembership.findMany({ where: { campaignId, userId: { in: owners }, role: 'PLAYER' }, select: { userId: true } })).map((m) => m.userId),
  );
  const npcSheets = new Set(sheets.filter((s) => !pcOwners.has(s.userId)).map((s) => s.id));
  const asking = new Map<string, string>();
  for (const r of readers) {
    if (!r.userId || r.role === 'GM') continue;
    if (sheets.some((s) => npcSheets.has(s.id) && s.userId !== r.userId)) asking.set(r.userId, r.role ?? 'SPECTATOR');
  }
  const seen = asking.size === 0 ? new Map<string, Seen>() : await seenBy(campaignId, [...asking].map(([userId, role]) => ({ userId, role })));
  // Per reader, the NPC sheets a token sent to them with its hit points is bound to.
  const viaToken = new Map<string, Set<string>>();
  for (const [userId, s] of seen) {
    const ids = new Set<string>();
    for (const tokenId of s.tokenIds) {
      const characterId = s.raw.get(tokenId)?.characterId;
      if (characterId && npcSheets.has(characterId) && sentTokenHp(s, tokenId)) ids.add(characterId);
    }
    viaToken.set(userId, ids);
  }
  const whole: SheetHpRule = (reader, sheet) =>
    reader.role === 'GM'
    || (!!reader.userId && reader.userId === sheet.userId)
    || pcOwners.has(sheet.userId);
  return {
    whole,
    hp: (reader, sheet) => whole(reader, sheet) || (!!reader.userId && viaToken.get(reader.userId)?.has(sheet.id) === true),
    seen: (reader, sheet) => whole(reader, sheet) || (!!reader.userId && seen.get(reader.userId)?.characterIds.has(sheet.id) === true),
  };
}

/** sheetReadRule's answer for the hit points alone. */
export async function sheetHpRule(campaignId: string, sheets: readonly HpSheet[], readers: readonly HpReader[]): Promise<SheetHpRule> {
  return (await sheetReadRule(campaignId, sheets, readers)).hp;
}

/** Whether every member reads the sheet whole (a PC), so what the table is shown of it, a roll made from it, may name it. */
export async function sheetReadByAll(campaignId: string, sheet: HpSheet): Promise<boolean> {
  return (await sheetReadRule(campaignId, [sheet], [])).whole({}, sheet);
}

/**
 * A membership row as `reader` is sent it: the sheets it lists only where the
 * rule above lets them read them whole (a PLAYER member's are PCs, their own
 * are theirs). Another member's NPC sheet ids go to the GM alone.
 */
export function membershipForReader<M extends { userId: string; role: string; characterIds: string[] }>(membership: M, reader: HpReader): M {
  if (reader.role === 'GM' || membership.userId === reader.userId || membership.role === 'PLAYER') return membership;
  return { ...membership, characterIds: [] };
}

/** A socket's user and campaign role, as the rule reads a reader. */
const readerOf = (s: unknown): HpReader => {
  const { userId, role } = s as AuthenticatedFields;
  return { userId, role };
};

/**
 * Send `event` about a character's hit points to each socket of the campaign
 * that may read them, as `payloadFor` builds it for that reader; nothing to
 * any other.
 */
export async function emitToSheetHpReaders(
  io: Server,
  campaignId: string,
  characterId: string,
  event: string,
  payloadFor: (reader: HpReader) => unknown,
): Promise<void> {
  const sheet = await prisma.character.findUnique({ where: { id: characterId }, select: { id: true, userId: true } });
  if (!sheet) return;
  const sockets = await campaignSockets(io, campaignId);
  const may = await sheetHpRule(campaignId, [sheet], sockets.map(readerOf));
  for (const s of stillInCampaign(sockets, campaignId)) {
    const reader = readerOf(s);
    if (may(reader, sheet)) s.emit(event, payloadFor(reader));
  }
}

/**
 * A token bound to this character now reaches players differently (placed,
 * removed, or its bar, controller, visibility, plane or mask changed). Each
 * player who may now read the sheet's hit points is sent them, so a bar the GM
 * turns on shows the sheet's numbers at once. Every other player is sent
 * `hp: null`, so a browser that kept numbers from before drops them (a bar
 * turned off, also while that token was hidden from them, or a token removed
 * and placed again with its bar off); the event names only the sheet's id.
 * The GM is sent nothing (nothing changed for them).
 * shortcut: a token that comes into a player's sight on a lit map, or a map switch, sends nothing here: they see the sheet's hit points from its next change or roster fetch, and keep old ones until then; hook the per-player map send if that ever matters.
 */
export async function resendSheetHp(io: Server, campaignId: string, characterId: string): Promise<void> {
  const character = await prisma.character.findUnique({ where: { id: characterId }, select: { id: true, userId: true, gameSystem: true, data: true } });
  const hp = character && extractCharacterHp(character.gameSystem, readJsonObject(sheetAsRead(character.gameSystem, character.data)));
  if (!character || !hp) return;
  const sockets = await campaignSockets(io, campaignId);
  const may = await sheetHpRule(campaignId, [character], sockets.map(readerOf));
  for (const s of stillInCampaign(sockets, campaignId)) {
    const reader = readerOf(s);
    if (reader.role === 'GM' || !reader.userId) continue;
    s.emit('character.hp.updated', { characterId, hp: may(reader, character) ? hp : null });
  }
}
