// Added for Mistwarden on 2026-12-26.
/**
 * What a map's painted fog covers (utils/tokenFog.ts), for what is sent and for what the rules read.
 *
 * - A player or spectator is not sent a creature that stands under it, as one the DM hides by hand: `fogCoverOf` gives the filter
 *   every send goes through (utils/spirit-layer.ts filterTokensByRole) its cover. A member's own tokens and those of their own
 *   characters are exempt.
 * - A creature that is therefore sent to no player at all counts as hidden wherever the rules read a token's `visible`
 *   (`asHidden`): its rolls are secret, it is unnamed in public, it sets off no player's reaction. Such copies are for reading
 *   only: a write reads the stored tokens again under the map's lock.
 * - The party's one token on a travel map is never covered: they know where they are.
 * - A player's character is known to the party: only its token goes, its place in the order and its open rolls stay (`partyKnown`).
 * What a change of the fog or a move across its edge sends: services/fogChange.ts.
 */

import type { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { NO_COVER, type FogCover } from '../utils/spirit-layer';
import { readTokens } from '../utils/prisma-json';
import { sideOf } from '../utils/rules/effects/aura';
import { underPaintedFog, type FoggedToken } from '../utils/tokenFog';
import type { GridFrame } from '../utils/tokenCentre';
import { GRID_FRAME_SELECT } from '../validators/maps';
import { characterSheets } from './sides';
import type { FogState } from '../types/walls';
import { FogTooLargeError, loadFogState, type Token } from '../websocket/shared';
import { playsSheet, playsToken } from '../utils/standIns';

type Db = Prisma.TransactionClient | typeof prisma;

/** The columns of a map that say what its fog covers; with `tokens`, whose are exempt. */
export const FOG_SELECT = { ...GRID_FRAME_SELECT, fogEnabled: true, fogData: true } as const satisfies Prisma.MapSelect;
export type FoggedMap = GridFrame & { fogEnabled: boolean; fogData: unknown };

/** Whether a token lies under this map's fog now, for anyone it does not exempt. The party's own marker never does. */
export function underFogOf(map: FoggedMap): (token: FoggedToken & { party?: boolean }) => boolean {
  if (!map.fogEnabled) return () => false;
  let revealed: readonly boolean[] = [];
  try {
    revealed = loadFogState(map, map.fogData as FogState | null).revealed;
  } catch (error) {
    // A map too large for fog has nothing revealed: its players' whole screen is covered.
    if (!(error instanceof FogTooLargeError)) throw error;
  }
  return (token) => token.party !== true && underPaintedFog(token, map, (cell) => revealed[cell] === true);
}

const charactersOn = (tokens: readonly Token[]): string[] => [...new Set(tokens.flatMap((t) => (t.characterId ? [t.characterId] : [])))];

/** Whose the tokens of a map are: the owner of each character on it, and which tokens are players' characters. Read for every token, whether or not one lies under the fog. */
interface Belonging { ownerOf: ReadonlyMap<string, string>; isParty: NonNullable<FogCover['isParty']> }
async function belongingOf(db: Db, campaignId: string, tokens: readonly Token[]): Promise<Belonging> {
  const ids = charactersOn(tokens);
  const [rows, players] = await Promise.all([
    ids.length > 0 ? db.character.findMany({ where: { campaignId, id: { in: ids } }, select: { id: true, userId: true, npc: true } }) : [],
    db.campaignMembership.findMany({ where: { campaignId, role: 'PLAYER' }, select: { userId: true } }),
  ]);
  const characters = await characterSheets(campaignId, rows, db);
  const playing = new Set(players.map((p) => p.userId));
  return {
    ownerOf: new Map(rows.map((c) => [c.id, c.userId])),
    // The party's by the one rule for sides (utils/rules/effects/aura.ts sideOf), and a player's kind of token: no pet, no ally of the DM's.
    isParty: (token) => {
      const by = { played: !!token.controlledBy && playing.has(token.controlledBy), npc: !!token.characterId && !characters.has(token.characterId) };
      return (token.type ?? (token.characterId ? 'player' : 'npc')) === 'player' && (by.played || !by.npc) && sideOf(token, by) === 'party';
    },
  };
}

const coverWith = (map: FoggedMap, { ownerOf, isParty }: Belonging): FogCover => {
  const under = underFogOf(map);
  return {
    covers: (token, controller, userId) => under(token)
      && !playsToken(controller, token)
      && !(!!token.characterId && ownerOf.has(token.characterId) && playsSheet(userId, { id: token.characterId, userId: ownerOf.get(token.characterId)! })),
    isParty,
  };
};

/**
 * The cover for what is told of a creature without its place: the turn order, whose turn a roll was made in, an open initiative roll.
 * The party is known to the party: a player's character stays there for everyone, as one out of sight in the dark does.
 */
export const partyKnown = (cover: FogCover): FogCover => ({
  covers: (token, controller, userId) => cover.covers(token, controller, userId) && cover.isParty?.(token as Token) !== true,
});

/** The cover of a map's fog, for each reader. Judged by where a token given to it stands, so it answers for a drag's frames too. */
export async function fogCoverOf(campaignId: string, map: (FoggedMap & { tokens: unknown }) | null | undefined, db: Db = prisma): Promise<FogCover> {
  return map?.fogEnabled ? coverWith(map, await belongingOf(db, campaignId, readTokens(map.tokens as Prisma.JsonValue))) : NO_COVER;
}

/** The covers of one map in two states of its fog or its tokens, the owners read once. */
export async function fogCoversOf(campaignId: string, tokens: readonly Token[], maps: readonly FoggedMap[], db: Db = prisma): Promise<FogCover[]> {
  if (!maps.some((m) => m.fogEnabled)) return maps.map(() => NO_COVER);
  const belonging = await belongingOf(db, campaignId, tokens);
  return maps.map((m) => (m.fogEnabled ? coverWith(m, belonging) : NO_COVER));
}

/** Which of a map's tokens are not the DM's alone: a player controls it, its sheet is a member's, or it is a player's character. */
export async function playedAmong(campaignId: string, tokens: readonly Token[], db: Db = prisma): Promise<(token: Token) => boolean> {
  const [{ ownerOf, isParty }, members] = await Promise.all([
    belongingOf(db, campaignId, tokens),
    db.campaignMembership.findMany({ where: { campaignId, role: { not: 'GM' } }, select: { userId: true, role: true } }),
  ]);
  const roleOf = new Map(members.map((m) => [m.userId, m.role]));
  return (t) => roleOf.get(t.controlledBy ?? '') === 'PLAYER' || roleOf.has(ownerOf.get(t.characterId ?? '') ?? '') || isParty(t);
}

/**
 * A map's tokens as the rules read them: one under the fog that is therefore sent to no player (nobody but the DM controls it,
 * its sheet, if any, is no player's, and it is no player's character) with `visible` off, as one hidden by hand. Never to be written back.
 */
export async function asHidden(campaignId: string, map: FoggedMap, tokens: Token[], db: Db = prisma): Promise<Token[]> {
  if (!map.fogEnabled) return tokens;
  const under = underFogOf(map);
  // Read with every move: whose a token is matters only for one under the fog.
  if (!tokens.some((t) => t.visible !== false && under(t))) return tokens;
  const somebodys = await playedAmong(campaignId, tokens, db);
  return tokens.map((t) => (t.visible !== false && under(t) && !somebodys(t) ? { ...t, visible: false } : t));
}

/** One token of a map as asHidden reads it, for a rule that was handed the token alone. */
export async function asHiddenOn(campaignId: string, mapId: string, token: Token): Promise<Token> {
  if (token.visible === false) return token;
  const map = await prisma.map.findUnique({ where: { id: mapId }, select: FOG_SELECT });
  return map ? (await asHidden(campaignId, map, [token]))[0] : token;
}

/** Every token of the campaign's maps as asHidden reads it, with its map; those of the map shown first. For reading only. */
export async function placedTokens(campaignId: string): Promise<Array<{ token: Token; mapId: string }>> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true, maps: { select: { id: true, tokens: true, ...FOG_SELECT } } } });
  const maps = (campaign?.maps ?? []).sort((a, b) => Number(b.id === campaign!.currentMapId) - Number(a.id === campaign!.currentMapId));
  return (await Promise.all(maps.map(async (m) => (await asHidden(campaignId, m, readTokens(m.tokens))).map((token) => ({ token, mapId: m.id }))))).flat();
}
