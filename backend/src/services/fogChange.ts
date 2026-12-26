// Added for Mistwarden on 2026-12-26.
/**
 * A change of a map's painted fog, and what it does to who is sent a token (services/fogCover.ts).
 *
 * `fogChange` is read under the map's lock, beside the write; `sendFogChange` tells the table in the map's turn to send. Each member hears
 * of it in one message, `fog:cells`, which carries the tokens that come and go for them, so no page holds a square and its creature
 * apart; a player hears nothing where the fog did not change. What hangs on a token that came or went follows
 * (`afterFogCrossed`): the order, the names auras go by, the hit points of its sheet, the areas that follow it.
 *
 * The sends of a map keep the order of its writes (utils/mapTokens.ts writeThenSend): one that reads longer never puts an older
 * state over a newer one. A move across the edge of the fog is told by the move itself (websocket/handlers/tokens.ts), a change over
 * REST, a push or a teleport by the whole map; `registerFogCrossing` lets the same things follow those.
 */

import type { Map as MapRow, Prisma } from '@prisma/client';
import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import logger from '../utils/logger';
import { effectiveGlobalIllumination } from '../utils/lightsDecide';
import { readTokens } from '../utils/prisma-json';
import { getSpiritVisibilityBatch, TIME_OF_DAY_SELECT, tokensSentUnder, type FogCover } from '../utils/spirit-layer';
import type { FogState } from '../types/walls';
import type { AuthenticatedSocket } from '../websocket/auth';
import { emitNewestState } from '../websocket/outgoingQueue';
import { broadcastFogState, broadcastMapData, loadFogState, revealedCellIndices, type Token } from '../websocket/shared';
import type { SendTurn } from '../utils/mapTokens';
import { getState as getCombatState } from '../websocket/initiativeState';
import { bestEffort, campaignSockets, getSocketInstance, stillInCampaign } from '../websocket/utils';
import { aurasAfterShown, withAreaWalls } from './areaZones';
import { seenUnder } from './effects';
import { fogCoverOf, fogCoversOf, FOG_SELECT, underFogOf, type FoggedMap } from './fogCover';
import { resendInitiativeState } from './initiative';
import { resendAreasOf } from './mapAreas';
import { canReadMap } from './permissions';
import { resendSheetHp, sheetReadRule, tokenSheetIdsSentTo } from './sheetHp';
import { onTokenMoved, type TokenMovedEvent } from './tokenMoved';

/** What a change of the fog does, as read under the lock. */
export interface FogChange {
  /** Whether any square changed: players hear nothing of a stroke that changes none. */
  changed: boolean;
  /** The map as written, and its fog before, where a token came under it or out of it; null where none did. */
  crossed: { map: MapRow; before: FoggedMap; ids: string[] } | null;
}

/** Read what the change from `before` to the map as `tx` has it now does. Called under the map's lock, after the write. */
export async function fogChange(tx: Prisma.TransactionClient, mapId: string, before: FoggedMap): Promise<FogChange> {
  const after = await tx.map.findUniqueOrThrow({ where: { id: mapId }, select: { tokens: true, ...FOG_SELECT } });
  const cells = (fog: unknown) => JSON.stringify((fog as FogState | null)?.revealed ?? null);
  const changed = before.fogEnabled !== after.fogEnabled || cells(before.fogData) !== cells(after.fogData);
  const [was, is] = [underFogOf(before), underFogOf(after)];
  const ids = changed ? readTokens(after.tokens).filter((t) => was(t) !== is(t)).map((t) => t.id) : [];
  const crossed = ids.length === 0 ? null : { map: await tx.map.findUniqueOrThrow({ where: { id: mapId } }), before, ids };
  return { changed, crossed };
}

/** The tokens a member has now and lacked, or has otherwise (a rider names its mount only beside it), and those gone from them. */
export function tokensComeAndGone(before: readonly Token[], after: readonly Token[]): { appeared: Token[]; gone: string[] } {
  const had = new Map(before.map((t) => [t.id, JSON.stringify(t)]));
  const has = new Set(after.map((t) => t.id));
  return { appeared: after.filter((t) => had.get(t.id) !== JSON.stringify(t)), gone: [...had.keys()].filter((id) => !has.has(id)) };
}

/** How often each map's fog changed in this process: a drag's decision of who sees the token holds for one state of it (websocket/handlers/tokens.ts). */
const versions = new Map<string, number>();
export const fogVersionOf = (mapId: string): number => versions.get(mapId) ?? 0;
export const fogHasChanged = (mapId: string): void => { versions.set(mapId, fogVersionOf(mapId) + 1); };

/** Tell the table of a change that is written: the GMs the whole grid, each player their open squares with the tokens that come and go. */
export async function sendFogChange(io: Server, campaignId: string, mapId: string, fog: FogState, { changed, crossed }: FogChange, turn: SendTurn): Promise<void> {
  fogHasChanged(mapId);
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true, ...TIME_OF_DAY_SELECT } });
  // A prepared map's fog is the GM's until they switch to it (canReadMap).
  const sockets = (await campaignSockets(io, campaignId)).filter((s) => canReadMap((s as unknown as AuthenticatedSocket).role, mapId, campaign?.currentMapId));
  const players = sockets.map((s) => s as unknown as AuthenticatedSocket).filter((s) => s.role !== 'GM');
  const tokensOf = crossed && players.length > 0 && campaign ? await comeAndGoneFor(campaignId, crossed, campaign, players) : null;
  if (turn.lost) return tellMapAnew(io, campaignId, mapId);
  const cells = { mapId, revealedCells: revealedCellIndices(fog), fogCols: fog.fogCols, fogRows: fog.fogRows, cellPx: fog.cellPx };
  for (const s of stillInCampaign(sockets, campaignId)) {
    const member = s as unknown as AuthenticatedSocket;
    if (member.role === 'GM') { emitNewestState(s, 'fog:updated', { mapId, fogState: fog }, mapId); continue; }
    if (!changed) continue;
    const tokens = tokensOf?.(member);
    // One that carries tokens is no whole state: a newer one must not take its place.
    if (tokens && (tokens.appeared.length > 0 || tokens.gone.length > 0)) s.emit('fog:cells', { ...cells, tokens });
    else emitNewestState(s, 'fog:cells', cells, mapId);
  }
}

/** A send that lost its turn (utils/mapTokens.ts inSendTurn) may be older than what went out since: the map and its fog as they are now go in its place. */
async function tellMapAnew(io: Server, campaignId: string, mapId: string): Promise<void> {
  await broadcastMapData(io, campaignId, { id: mapId });
  const map = await prisma.map.findUnique({ where: { id: mapId }, select: FOG_SELECT });
  if (map?.fogEnabled) await broadcastFogState(io, campaignId, mapId, loadFogState(map, map.fogData as FogState | null));
}

/** After sendFogChange, the map's turn to send handed on: what hangs on the tokens that came or went. */
export async function afterFogChange(io: Server, campaignId: string, mapId: string, { crossed }: FogChange): Promise<void> {
  if (!crossed) return;
  await bestEffort('what follows a change of the fog', async () => {
    const [before] = await fogCoversOf(campaignId, readTokens(crossed.map.tokens), [crossed.before]);
    await afterFogCrossed(io, campaignId, mapId, crossed.ids, before);
  });
}

async function comeAndGoneFor(campaignId: string, { map, before }: NonNullable<FogChange['crossed']>, campaign: Parameters<typeof effectiveGlobalIllumination>[1], players: readonly AuthenticatedSocket[]) {
  const tokens = readTokens(map.tokens);
  const [[was, is], spirit, sheetIdsOf, walled] = await Promise.all([
    fogCoversOf(campaignId, tokens, [before, map]),
    getSpiritVisibilityBatch(campaignId, players.flatMap((p) => p.userId ?? [])),
    tokenSheetIdsSentTo(campaignId, players, tokens),
    withAreaWalls(map),
  ]);
  const sight = { ...walled, globalIllumination: effectiveGlobalIllumination(map.globalIllumination, campaign) };
  // Two tabs of one member are sent the same: worked out once.
  const done = new Map<string, ReturnType<typeof tokensComeAndGone>>();
  return (member: AuthenticatedSocket) => {
    const key = `${member.role} ${member.userId}`;
    const known = done.get(key);
    if (known) return known;
    const [had, has] = tokensSentUnder([was, is], sight, member.role ?? 'PLAYER', spirit.get(member.userId ?? '') ?? false, member.userId, sheetIdsOf(member));
    const result = tokensComeAndGone(had, has);
    done.set(key, result);
    return result;
  };
}

/**
 * These tokens came under a map's painted fog or out of it: what goes by who is sent them follows, as after one is hidden or shown
 * by hand (routes/maps.ts). `before`: the cover as it was. Only the members who are sent one of them now and were not, or were and
 * are not, are told anything: nobody hears of a creature that is kept from them another way. The effects a page asks for itself
 * as its tokens change. Never fails the change.
 */
export async function afterFogCrossed(io: Server, campaignId: string, mapId: string, tokenIds: readonly string[], before: FogCover, areas = true): Promise<void> {
  if (tokenIds.length === 0) return;
  await bestEffort('what follows a token across the fog', async () => {
    const [map, campaign, members] = await Promise.all([
      prisma.map.findUnique({ where: { id: mapId }, select: { tokens: true } }),
      prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } }),
      prisma.campaignMembership.findMany({ where: { campaignId, role: { not: 'GM' } }, select: { userId: true, role: true } }),
    ]);
    if (!map || campaign?.currentMapId !== mapId) return;
    const [was, is] = await seenUnder(campaignId, members, [before, undefined]);
    const concerned = new Map(tokenIds.map((id) => [id, new Set(members.filter((m) => was.get(m.userId)?.sent.has(id) !== is.get(m.userId)?.sent.has(id)).map((m) => m.userId))]));
    const all = new Set([...concerned.values()].flatMap((ids) => [...ids]));
    if (all.size === 0) return;
    if (getCombatState(campaignId).active) await resendInitiativeState(io, campaignId);
    const crossed = readTokens(map.tokens).filter((t) => concerned.get(t.id)?.size);
    await aurasAfterShown(io, campaignId, mapId, crossed.map((t) => t.id));
    if (areas) await resendAreasOf(campaignId, mapId, concerned);
    const sheetIds = [...new Set(crossed.flatMap((t) => t.characterId ?? []))];
    if (sheetIds.length === 0) return;
    const sheets = await prisma.character.findMany({ where: { id: { in: sheetIds }, campaignId }, select: { id: true, userId: true, npc: true } });
    const { named } = await sheetReadRule(campaignId, sheets, members, was);
    // A player character's are read by every member wherever it stands: nothing to say of them.
    for (const sheet of sheets.filter((c) => !named({}, c))) {
      await resendSheetHp(io, campaignId, sheet.id, new Set(members.filter((m) => named(m, sheet)).map((m) => m.userId)), [], all);
    }
  });
}

/** An edit of the map or of a token's size changed which tokens lie under the fog, once the map is sent: what hangs on them follows. `was`, `now`: the map before and after. */
export async function afterFogEdited(io: Server, campaignId: string, mapId: string, was: FoggedMap & { tokens: unknown }, now: FoggedMap & { tokens: unknown }): Promise<void> {
  if (!was.fogEnabled && !now.fogEnabled) return;
  await bestEffort('what follows an edit of the fog', async () => {
    const before = readTokens(was.tokens as Prisma.JsonValue);
    const stood = new Map(before.map((t) => [t.id, t]));
    const ids = tokensAcross(was, now);
    if (ids.length === 0) return;
    const [cover] = await fogCoversOf(campaignId, before, [was]);
    // The areas went with the map (websocket/shared.ts broadcastMapData).
    await afterFogCrossed(io, campaignId, mapId, ids, { covers: (t, controller, userId) => cover.covers(stood.get((t as Token).id) ?? t, controller, userId) }, false);
  });
}

/** The tokens under the fog on one of these two states of a map and not on the other. */
export function tokensAcross(was: FoggedMap & { tokens: unknown }, now: FoggedMap & { tokens: unknown }): string[] {
  if (!was.fogEnabled && !now.fogEnabled) return [];
  const stood = new Map(readTokens(was.tokens as Prisma.JsonValue).map((t) => [t.id, t]));
  const [coveredThen, coveredNow] = [underFogOf(was), underFogOf(now)];
  return readTokens(now.tokens as Prisma.JsonValue).filter((t) => { const then = stood.get(t.id); return then && coveredThen(then) !== coveredNow(t); }).map((t) => t.id);
}

/** A token moved, by whoever and however: where that took it across the edge of the fog, the same follows. The areas move with it by themselves (areaZones.ts followToken). */
async function crossedByMove(event: TokenMovedEvent): Promise<void> {
  const map = await prisma.map.findUnique({ where: { id: event.mapId }, select: { tokens: true, ...FOG_SELECT } });
  const token = map?.fogEnabled ? readTokens(map.tokens).find((t) => t.id === event.tokenId) : undefined;
  if (!map || !token) return;
  const under = underFogOf(map);
  if (under({ ...token, position: event.from }) === under(token)) return;
  const cover = await fogCoverOf(event.campaignId, map);
  const before: FogCover = { covers: (t, controller, userId) => cover.covers((t as Token).id === token.id ? { ...t, position: event.from } : t, controller, userId) };
  await afterFogCrossed(getSocketInstance(), event.campaignId, event.mapId, [token.id], before, false);
}

let unhook: (() => void) | null = null;
/** Let what hangs on a token follow its moves across the fog, once per process. */
export function registerFogCrossing(): void {
  unhook ??= onTokenMoved((event) => crossedByMove(event).catch((err) => { logger.warn('a move across the fog not followed', { err, tokenId: event.tokenId }); }));
}
