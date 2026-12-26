// Added for Mistwarden on 2026-12-14 (C-p08).
/**
 * Teleport (`token.teleport`): a spell puts a token somewhere else with no
 * path between (Misty Step, Dimension Door; SRD 5.1).
 *
 * - **Range:** the straight-line distance from the token to the destination,
 *   by the map's diagonal rule, at most the spell's range.
 * - **Line of sight:** no wall or closed door between the token's centre and
 *   the destination's (utils/raycasting.ts sightLineBlocked). Without it a
 *   player's teleport is refused; the DM may confirm it anyway (`override`).
 * - **Take along:** willing creatures within 5 feet of the token, as many as
 *   the spell allows (Misty Step none, Dimension Door one). They keep where
 *   they stood beside it. For a player only a shown token on the same plane
 *   that is not hostile counts as willing; the DM names anyone.
 * - **Vanish:** in a fight, the token is hidden until its next turn starts.
 *
 * The move goes through the token-moved hook as `kind: 'teleport'`, so it
 * provokes no opportunity attack and costs no movement (services/movement.ts),
 * while a grapple it breaks still ends. A teleporting rider gets off its
 * mount, and a teleporting mount leaves its riders.
 *
 * It spends no spell slot and no action: casting the spell does that, as for
 * any spell. The map is sent again to everyone as each may see it.
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { readTokens, toJson } from '../utils/prisma-json';
import { withMapsLocked, isOnSnapStep, mayPlaceFreely, clampTokenPosition } from '../utils/mapTokens';
import { cellOnMap, hexDistance, isHexGrid, tokenCentre, type GridFrame } from '../utils/tokenCentre';
import { gridFeet } from '../utils/movementCost';
import { sightLineBlocked } from '../utils/raycasting';
import { uncouple } from '../utils/mounts';
import { canActOnTokenPlane, viewerIdFor, type FogCover } from '../utils/spirit-layer';
import { fogCoverOf, FOG_SELECT } from './fogCover';
import { tokenPublicName } from '../utils/tokenDisplayName';
import logger from '../utils/logger';
import type { WallSegment } from '../types/walls';
import { canControlToken, canMoveTokensNow, canReadMap, PAUSED_MOVE_REFUSAL } from './permissions';
import { afterTokenMoved } from './tokenMoved';
import { memberSent } from './forcedMove';
import { withinReach, type ReachMap } from './reactions';
import { resendInitiativeState } from './initiative';
import { broadcastMapData, type Token } from '../websocket/shared';
import { getState } from '../websocket/initiativeState';
import { TAKE_ALONG_MAX, type TeleportRequest } from '../validators/movement';
import type { EconomyActor } from './turnEconomy';

/** The teleport spells the server knows: range in feet, and how many willing creatures come along. SRD 5.1. */
export const TELEPORT_SPELLS: Readonly<Record<string, { rangeFt: number; takeAlong: number }>> = {
  'Misty Step': { rangeFt: 30, takeAlong: 0 },
  'Dimension Door': { rangeFt: 500, takeAlong: 1 },
};

/** How near a creature must stand to be taken along (Dimension Door: within 5 feet). */
export const TAKE_ALONG_REACH_FT = 5;

/** What a teleport to the destination meets, as the dialog shows it. */
export interface TeleportCheck {
  rangeFt: number;
  distanceFt: number;
  inRange: boolean;
  /** False when a wall or closed door stands between the token and the destination. */
  lineOfSight: boolean;
  /** How many creatures the spell takes along. */
  takeAlongMax: number;
}

export type TeleportOutcome =
  | { ok: true; check: TeleportCheck; moved: boolean }
  | { ok: false; error: string; reason?: 'range' | 'lineOfSight'; check?: TeleportCheck };

const refuse = (error: string): TeleportOutcome => ({ ok: false, error });

/**
 * The spell's range and companions: the known table, else the range the
 * request names, with up to TAKE_ALONG_MAX companions for the DM and none for
 * a player (an unknown spell would otherwise let them move creatures they do not control).
 */
export function spellReach(spell: string, rangeFt: number | undefined, gm: boolean): { rangeFt: number; takeAlong: number } | null {
  const known = Object.entries(TELEPORT_SPELLS).find(([name]) => name.toLowerCase() === spell.toLowerCase())?.[1];
  if (known) return known;
  return rangeFt === undefined ? null : { rangeFt, takeAlong: gm ? TAKE_ALONG_MAX : 0 };
}

/** Whether a token of `size` standing at `to` is wholly on the map (clampTokenPosition would leave it where it is). */
function fitsOnMap(to: { x: number; y: number }, size: { width: number; height: number } | null | undefined, frame: GridFrame): boolean {
  const kept = clampTokenPosition(to, size ?? { width: 1, height: 1 }, frame);
  return cellOnMap(to, frame) && kept.x === to.x && kept.y === to.y;
}

/** Range and line of sight from `token` to `to` on a map. */
export function checkTeleport(token: Token, to: { x: number; y: number }, map: GridFrame & { feetPerSquare: number; diagonalRule: string; wallSegments: unknown }, reach: { rangeFt: number; takeAlong: number }): TeleportCheck {
  const feetPerSquare = map.feetPerSquare || 5;
  const distanceFt = isHexGrid(map)
    ? hexDistance(token.position, to, map) * feetPerSquare
    : gridFeet(token.position, to, feetPerSquare, map.diagonalRule === 'alternating' ? 'alternating' : 'flat');
  const walls = (Array.isArray(map.wallSegments) ? map.wallSegments : []) as WallSegment[];
  const blocked = sightLineBlocked(tokenCentre(token, map), tokenCentre({ ...token, position: to }, map), walls);
  return { rangeFt: reach.rangeFt, distanceFt, inRange: distanceFt <= reach.rangeFt, lineOfSight: !blocked, takeAlongMax: reach.takeAlong };
}

/** Why a creature cannot come along, or null when it can. */
function takeAlongRefusal(actor: EconomyActor, token: Token, other: Token | undefined, grid: ReachMap, cover: FogCover): string | null {
  const gm = actor.role === 'GM';
  if (!other || other.id === token.id || (!gm && (other.visible === false || cover.covers(other, viewerIdFor(actor.role, actor.userId), actor.userId)))) return 'Token not found';
  if (other.layer !== token.layer) return `${tokenPublicName(other)} is on another plane`;
  if (!gm && other.disposition === 'hostile') return `${tokenPublicName(other)} is not willing: the DM can take it along`;
  if (!withinReach(token, other, TAKE_ALONG_REACH_FT, grid)) return `${tokenPublicName(other)} is not within ${TAKE_ALONG_REACH_FT} feet`;
  return null;
}

/** Tokens hidden by a teleport's Vanish, until their next turn starts: tokenId → where. */
// shortcut: held in memory, so a restart, or a fight that ends first, leaves the token hidden for the DM to show by hand; store it on the token if that bites.
const vanished = new Map<string, { campaignId: string; mapId: string }>();

/** Teleport a token (the file's head says the rules). */
export async function teleportToken(io: Server, actor: EconomyActor, data: TeleportRequest): Promise<TeleportOutcome> {
  const gm = actor.role === 'GM';
  const reach = spellReach(data.spell, data.rangeFt, gm);
  if (!reach) return refuse(`Name the range of ${data.spell}: only ${Object.keys(TELEPORT_SPELLS).join(' and ')} are known`);

  const map = await prisma.map.findUnique({
    where: { id: data.mapId },
    include: { campaign: { select: { status: true, currentMapId: true } } },
  });
  if (!map || map.campaignId !== actor.campaignId || !canReadMap(actor.role, map.id, map.campaign.currentMapId)) return refuse('Map not found');
  const tokens = readTokens(map.tokens);
  const token = tokens.find((t) => t.id === data.tokenId);
  // One a player is not sent is answered as one that is not there, after the same work.
  if (!token || !canControlToken(actor.role, token.controlledBy, actor.userId)) {
    return refuse(!gm && (await memberSent(actor.campaignId, actor, data.tokenId)) ? 'You can only teleport your own token' : 'Token not found');
  }
  if (!(await canActOnTokenPlane(actor.role, token, actor.campaignId, actor.userId))) return refuse('You cannot interact with spirit layer tokens');

  const size = token.size ?? { width: 1, height: 1 };
  if (!isOnSnapStep(data.to, size) && !mayPlaceFreely(actor.role, map)) return refuse('Pick a whole square to arrive in');
  if (!fitsOnMap(data.to, token.size, map)) return refuse('The destination is off the map');

  const check = checkTeleport(token, data.to, map, reach);
  if (data.preview) return { ok: true, check, moved: false };

  if (!canMoveTokensNow(actor.role, map.campaign.status)) return refuse(PAUSED_MOVE_REFUSAL);
  if (!check.inRange) return { ok: false, error: `Out of range: ${check.distanceFt} ft, ${data.spell} reaches ${check.rangeFt} ft`, reason: 'range', check };
  if (!check.lineOfSight && !(gm && data.override)) {
    return { ok: false, error: gm ? 'A wall blocks the line of sight. Confirm to teleport anyway.' : 'A wall blocks the line of sight. The DM can still confirm it.', reason: 'lineOfSight', check };
  }
  const takeAlong = data.takeAlong ?? [];
  if (takeAlong.length > reach.takeAlong) return refuse(reach.takeAlong === 0 ? `${data.spell} takes no one along` : `${data.spell} takes along at most ${reach.takeAlong}`);
  for (const otherId of takeAlong) if (!(await memberSent(actor.campaignId, actor, otherId))) return refuse('Token not found');
  const fight = getState(actor.campaignId);
  if (data.vanish && !(fight.active && fight.combatants.some((c) => c.tokenId === token.id))) return refuse('Vanishing lasts until the next turn: only in a fight, for a creature in it');

  const written = await withMapsLocked([map.id], async (tx) => {
    const fresh = await tx.map.findUniqueOrThrow({ where: { id: map.id }, select: { tokens: true, feetPerSquare: true, ...FOG_SELECT } });
    const cover = await fogCoverOf(actor.campaignId, fresh, tx);
    let next = readTokens(fresh.tokens);
    const self = next.find((t) => t.id === token.id);
    if (!self) return { refused: 'Token not found' };
    const shift = { x: data.to.x - self.position.x, y: data.to.y - self.position.y };
    const moves: Array<{ id: string; from: { x: number; y: number }; to: { x: number; y: number } }> = [{ id: self.id, from: self.position, to: data.to }];
    for (const otherId of takeAlong) {
      const other = next.find((t) => t.id === otherId);
      const why = takeAlongRefusal(actor, self, other, { ...fresh, gridType: fresh.gridType as ReachMap['gridType'], feetPerSquare: fresh.feetPerSquare || 5 }, cover);
      if (why) return { refused: why };
      const to = { x: other!.position.x + shift.x, y: other!.position.y + shift.y };
      if (!fitsOnMap(to, other!.size, fresh)) return { refused: `There is no room for ${tokenPublicName(other!)} beside the destination` };
      moves.push({ id: other!.id, from: other!.position, to });
    }
    // Only a shown token vanishes: one the DM keeps hidden stays hidden, and is not shown at its next turn.
    const vanishes = !!data.vanish && self.visible !== false;
    for (const m of moves) next = uncouple(next, m.id);
    next = next.map((t) => {
      const m = moves.find((mv) => mv.id === t.id);
      if (!m) return t;
      return { ...t, position: m.to, ...(vanishes && t.id === self.id && { visible: false }) };
    });
    const row = await tx.map.update({ where: { id: map.id }, data: { tokens: toJson(next) } });
    return { row, moves, vanishes };
  });
  if ('refused' in written) return refuse(written.refused ?? 'That did not work');

  if (written.vanishes) vanished.set(token.id, { campaignId: actor.campaignId, mapId: map.id });
  await broadcastMapData(io, actor.campaignId, written.row);
  if (written.vanishes) await resendInitiativeState(io, actor.campaignId);
  const group = written.moves.map((m) => m.id);
  for (const m of written.moves) {
    await afterTokenMoved({ campaignId: actor.campaignId, mapId: map.id, tokenId: m.id, from: m.from, to: m.to, byUserId: actor.userId, kind: 'teleport', group });
  }
  return { ok: true, check, moved: true };
}

/** At a turn's start: the acting token, if a teleport hid it, is shown again (services/effectClock.ts onTurnChange). */
export async function revealVanished(io: Server, campaignId: string, tokenId: string | null): Promise<boolean> {
  const held = tokenId ? vanished.get(tokenId) : undefined;
  if (!tokenId || !held || held.campaignId !== campaignId) return false;
  vanished.delete(tokenId);
  try {
    const row = await withMapsLocked([held.mapId], async (tx) => {
      const fresh = await tx.map.findUnique({ where: { id: held.mapId }, select: { tokens: true } });
      const tokens = readTokens(fresh?.tokens);
      if (!tokens.some((t) => t.id === tokenId && t.visible === false)) return null;
      return tx.map.update({ where: { id: held.mapId }, data: { tokens: toJson(tokens.map((t) => (t.id === tokenId ? { ...t, visible: true } : t))) } });
    });
    if (!row) return false;
    await broadcastMapData(io, campaignId, row);
    await resendInitiativeState(io, campaignId);
    return true;
  } catch (err) {
    logger.warn('A vanished token was not shown again; the DM can show it', { err, tokenId });
    return false;
  }
}

/** Forget every vanished token (tests). */
export function clearVanished(): void {
  vanished.clear();
}
