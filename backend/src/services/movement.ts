// Added for Mistwarden on 2026-12-14 (C-p08).
/**
 * The feet a combatant moves on its turn (SRD 5.1, Movement and Position),
 * counted into its turn economy (`economy.movementFt`, C-p07's contract in
 * websocket/initiativeState.ts) through the token-moved hook
 * (services/tokenMoved.ts). The turn's start clears it (startTurn).
 *
 * - Only in an active fight, and only the combatant whose turn it is: a token
 *   moved on another's turn (the DM placing it, a shove) costs nothing.
 * - A rider carried by its mount moves nothing itself.
 * - A teleport costs no movement.
 * - Each square costs the map's feet per square, double where the token's
 *   footprint enters a square the DM painted as difficult terrain
 *   (`Map.difficultCells`, utils/movementCost.ts) or a square whose centre
 *   lies in an area with difficult terrain for everyone (Spike Growth, Web;
 *   utils/areaGeometry.ts areaDifficultCells); on a hex map each hex costs
 *   the feet per hex, terrain not counted.
 *
 * The budget is only shown (the speed, doubled while `dashed`;
 * utils/movementCost.ts movementBudgetFt): a move past it is allowed and
 * counted. The count can be put right by hand (`economy.set` movementFt).
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { readTokens } from '../utils/prisma-json';
import { hexDistance, isHexGrid } from '../utils/tokenCentre';
import { difficultCellSet, pathCostFt, straightPath } from '../utils/movementCost';
import { areaDifficultCells } from '../utils/areaGeometry';
import { frameOf } from './areaZones';
import { getState } from '../websocket/initiativeState';
import { getSocketInstance } from '../websocket/utils';
import { onTokenMoved, type TokenMovedEvent } from './tokenMoved';
import { changeEconomy } from './turnEconomy';
import { resendInitiativeState } from './initiative';

/** The feet a move cost, and what was counted: 0 where it does not count. */
export async function countMovement(io: Server, event: TokenMovedEvent): Promise<number> {
  if (event.kind === 'teleport') return 0;
  const state = getState(event.campaignId);
  if (!state.active || state.currentTokenId !== event.tokenId) return 0;
  const map = await prisma.map.findUnique({
    where: { id: event.mapId },
    select: {
      campaignId: true, tokens: true, difficultCells: true, feetPerSquare: true, diagonalRule: true, width: true, height: true, gridSize: true, gridType: true, gridOffsetX: true, gridOffsetY: true,
      campaign: { select: { gameSystem: true } },
      areas: { where: { kind: 'area', audience: 'ALL' } },
    },
  });
  if (!map || map.campaignId !== event.campaignId) return 0;
  const token = readTokens(map.tokens).find((t) => t.id === event.tokenId);
  if (!token || token.mountedOn) return 0;
  const feetPerSquare = map.feetPerSquare || 5;
  // shortcut: `event.path` is never set yet (token.move.end sends only the drop), so the straight line is counted; a walk around difficult terrain counts as if through it until the drag's path reaches the server.
  const feet = isHexGrid(map)
    ? hexDistance(event.from, event.to, map) * feetPerSquare
    : pathCostFt(event.from, event.path ?? straightPath(event.from, event.to), {
      feetPerSquare,
      diagonalRule: map.diagonalRule === 'alternating' ? 'alternating' : 'flat',
      // shortcut: Plant Growth's overgrowth costs 4 squares a square and Spike Growth deals 2d4 per 5 ft moved; both count as plain difficult terrain (double) here, upgrade when an area can carry its own cost.
      difficult: new Set([...difficultCellSet(map.difficultCells), ...areaDifficultCells(map.areas, frameOf(map, map.campaign?.gameSystem))]),
      size: token.size,
    });
  if (feet <= 0) return 0;
  const changed = changeEconomy(event.campaignId, event.tokenId, (e) => ({ ...e, movementFt: Math.min(10000, Math.round(e.movementFt + feet)) }));
  if (!changed.ok) return 0;
  await resendInitiativeState(io, event.campaignId);
  return feet;
}

let unhook: (() => void) | null = null;

/** Count moves into the turn economy, once per process. */
export function registerMovementHooks(): void {
  if (unhook) return;
  unhook = onTokenMoved(async (event) => {
    await countMovement(getSocketInstance(), event);
  });
}
