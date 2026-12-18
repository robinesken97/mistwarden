// Added for Mistwarden on 2026-12-18.
// ============================================
// Who may read a character sheet's hit points, and the sends that follow it.
//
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
// would still say the creature was hit), and the sheet without them.
// ============================================

import type { Server } from 'socket.io';
import type { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import type { AuthenticatedFields } from '../websocket/auth';
import { campaignSockets, stillInCampaign } from '../websocket/utils';
import { seenBy, sentTokenHp } from './effects';
import { extractCharacterHp } from '../utils/characterHp';
import { readJsonObject } from '../utils/prisma-json';
import { sheetAsRead } from '../legacy/sheetConversion';

/** Who reads: a socket's or a request's user and campaign role. */
export interface HpReader { userId?: string; role?: string }
/** A sheet as the rule reads it: its id and its owner. */
export interface HpSheet { id: string; userId: string }

/** Whether `reader` may read `sheet`'s hit points; built by sheetHpRule for the sheets and readers given to it. */
export type SheetHpRule = (reader: HpReader, sheet: HpSheet) => boolean;

/**
 * The rule for these sheets and readers in the campaign, read once: whose
 * sheets are PCs (the owner a PLAYER member, as sendHpUpdated always judged
 * it), and, only where a non-GM may read an NPC sheet they do not own, what
 * the map sends them (seenBy).
 */
export async function sheetHpRule(campaignId: string, sheets: readonly HpSheet[], readers: readonly HpReader[]): Promise<SheetHpRule> {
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
  const seen = asking.size === 0 ? new Map() : await seenBy(campaignId, [...asking].map(([userId, role]) => ({ userId, role })));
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
  return (reader, sheet) =>
    reader.role === 'GM'
    || (!!reader.userId && reader.userId === sheet.userId)
    || pcOwners.has(sheet.userId)
    || (!!reader.userId && viaToken.get(reader.userId)?.has(sheet.id) === true);
}

/** The sheet without its hit points, death saves and hit dice (any system's: `hp`, `hitPoints`), for a reader sheetHpRule keeps them from. */
export function sheetWithoutHp<C extends { data: Prisma.JsonValue }>(character: C): C {
  const data = character.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return character;
  const { hp: _hp, hitPoints: _hitPoints, deathSaves: _deathSaves, hitDice: _hitDice, ...rest } = data as Record<string, unknown>;
  return { ...character, data: rest as Prisma.JsonValue };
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
 * A token bound to this character now reaches players differently (its bar,
 * controller, visibility, plane or mask changed). Each player who may now
 * read the sheet's hit points is sent them, so a bar the GM turns on shows
 * the sheet's numbers at once. A player sent a token bound to it who may no
 * longer read them is sent `hp: null`, so their browser drops the numbers it
 * kept (a bar turned off); they see that token change anyway. Nobody else is
 * sent anything, the GM neither (nothing changed for them).
 * shortcut: a token that comes into a player's sight on a lit map, or a map switch, sends nothing here: they see the sheet's hit points from its next change or roster fetch, and keep old ones until then; hook the per-player map send if that ever matters.
 */
export async function resendSheetHp(io: Server, campaignId: string, characterId: string): Promise<void> {
  const character = await prisma.character.findUnique({ where: { id: characterId }, select: { id: true, userId: true, gameSystem: true, data: true } });
  const hp = character && extractCharacterHp(character.gameSystem, readJsonObject(sheetAsRead(character.gameSystem, character.data)));
  if (!character || !hp) return;
  const sockets = await campaignSockets(io, campaignId);
  const readers = sockets.map(readerOf);
  const may = await sheetHpRule(campaignId, [character], readers);
  const players = new Map(readers.flatMap((r) => (r.userId && r.role !== 'GM' ? [[r.userId, r.role ?? 'SPECTATOR'] as const] : [])));
  const seen = await seenBy(campaignId, [...players].map(([userId, role]) => ({ userId, role })));
  for (const s of stillInCampaign(sockets, campaignId)) {
    const reader = readerOf(s);
    if (reader.role === 'GM' || !reader.userId) continue;
    if (may(reader, character)) s.emit('character.hp.updated', { characterId, hp });
    else if (seen.get(reader.userId)?.characterIds.has(characterId)) s.emit('character.hp.updated', { characterId, hp: null });
  }
}
