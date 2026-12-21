// Added for Mistwarden on 2026-12-14 (C-p08).
/**
 * The feet a combatant moves on its turn (SRD 5.1, Movement and Position),
 * counted into its turn economy (`economy.movementFt`, C-p07's contract in
 * websocket/initiativeState.ts), and the limit they stop at. The turn's start
 * clears them (startTurn).
 *
 * Only while the campaign's `automation.movement` is on (utils/movementCost.ts
 * movementRule); off, nothing is counted and nothing is refused, but for a
 * surprised combatant on its first turn (SRD 5.1, Surprise; the campaign's
 * `rules.surprise` 2014-skip-turn), whose every move is refused.
 *
 * - Only in an active fight, and only the combatant whose turn it is: a token
 *   moved on another's turn (the DM placing it, a shove) costs nothing.
 * - A rider carried by its mount moves nothing itself.
 * - A teleport costs no movement, nor does a token the GM puts somewhere over
 *   REST or with "Place anyway" (token.move.end `placeAnyway`).
 * - Each square costs the map's feet per square, double where the token's
 *   footprint enters a square the DM painted as difficult terrain
 *   (`Map.difficultCells`, utils/movementCost.ts) or a square whose centre
 *   lies in an area with difficult terrain for everyone (Spike Growth, Web;
 *   utils/areaGeometry.ts areaDifficultCells), four times in a square of an
 *   area whose foot costs 4 (Plant Growth, Wall of Thorns: `movementCost`,
 *   areaMovementCosts); on a hex map each hex costs
 *   the feet per hex,  terrain (and climbing or swimming) not counted.
 * - Climbing or swimming (`economy.moving`, set from the token card) without
 *   a climbing or swimming speed costs 1 extra foot per foot, on top of
 *   difficult terrain (utils/movementCost.ts moveIsSlowed, moveMultiplier).
 *
 * The budget is the speed for how the creature moves (services/creatureSpeeds.ts
 * turnSpeed), the same again after Dash. It is worked out here alone and sent
 * with the economy to the DM and the token's controller (budgetsOf,
 * services/initiative.ts). A move past it is refused whole, before anything is
 * written (reserveMove). An unknown speed is no limit, its feet are counted.
 *
 * The check belongs to the write: the drop (websocket/handlers/tokens.ts) and
 * a player's token update (routes/maps.ts) call reserveMove under the map's
 * lock, so two drops at once are judged one after the other, each from where
 * the last one left the token; the feet are added in the same step as they are
 * checked and given back if the write fails (releaseMove).
 */

import type { Prisma } from '@prisma/client';
import { prisma } from '../config/database';
import { hexDistance, isHexGrid } from '../utils/tokenCentre';
import { difficultCellSet, movementBudgetFt, movementRule, moveIsSlowed, pathCostFt, straightPath } from '../utils/movementCost';
import type { Token } from '../websocket/shared';
import { areaDifficultCells, areaMovementCosts } from '../utils/areaGeometry';
import { frameOf } from './areaZones';
import { economyOf, getState, type CombatState } from '../websocket/initiativeState';
import { onCharacterUpdated } from '../websocket/utils';
import { inBackground } from '../utils/backgroundWork';
import { speedsOfTokens, turnSpeed } from './creatureSpeeds';
import { changeEconomy, surpriseRefusal } from './turnEconomy';
import { resendInitiative } from './initiative';

/** Feet counted for a move that is about to be written; releaseMove gives them back. */
export interface ReservedMove { campaignId: string; tokenId: string; feet: number; turn: string }

const turnOf = (state: CombatState) => `${state.round}/${state.currentTokenId}`;

/**
 * Check the acting combatant's move against its budget and count it, in one
 * step. `before` and `after` are the map's tokens under its lock, around the
 * write. `refused` says why the move may not be written: nothing of it may
 * then happen, the tokens moved with it included. `reserved` is null where
 * the move costs nothing.
 */
export async function reserveMove(tx: Prisma.TransactionClient, campaignId: string, mapId: string, before: readonly Token[], after: readonly Token[]): Promise<{ refused: string } | { reserved: ReservedMove | null }> {
  const free = { reserved: null };
  const tokenId = getState(campaignId).active ? getState(campaignId).currentTokenId : null;
  const token = before.find((t) => t.id === tokenId);
  const to = after.find((t) => t.id === tokenId)?.position;
  if (!token || !to || token.mountedOn || (token.position.x === to.x && token.position.y === to.y)) return free;
  const map = await tx.map.findUnique({
    where: { id: mapId },
    select: {
      difficultCells: true, feetPerSquare: true, diagonalRule: true, width: true, height: true, gridSize: true, gridType: true, gridOffsetX: true, gridOffsetY: true,
      campaign: { select: { gameSystem: true, automation: true, rules: true } },
      areas: { where: { kind: 'area', audience: 'ALL' } },
    },
  });
  if (!map) return free;
  // A surprised creature moves not at all on its first turn (SRD 5.1, Surprise), whether or not the feet are counted.
  const rules = map.campaign.rules && typeof map.campaign.rules === 'object' && !Array.isArray(map.campaign.rules) ? map.campaign.rules as Record<string, unknown> : {};
  const surprised = surpriseRefusal(getState(campaignId).combatants.find((c) => c.tokenId === token.id), rules, 'act');
  if (surprised && getState(campaignId).currentTokenId === token.id) return { refused: surprised };
  if (movementRule(map.campaign.automation) === 'manual') return free;
  const speeds = (await speedsOfTokens(tx, campaignId, [token], map.campaign.rules)).get(token.id)!;
  const feetPerSquare = map.feetPerSquare || 5;
  const frame = frameOf(map, map.campaign.gameSystem, map.campaign.rules);
  const terrain = new Set([...difficultCellSet(map.difficultCells), ...areaDifficultCells(map.areas, frame)]);
  const costly = areaMovementCosts(map.areas, frame);
  // shortcut: the drop says only where the move ends, so the straight line is counted; a walk around difficult terrain counts as if through it until the drag's path reaches the server.
  const cost = (moving: 'climb' | 'swim' | undefined, difficult: ReadonlySet<string>, dear: ReadonlyMap<string, number> = costly) => (isHexGrid(map)
    ? hexDistance(token.position, to, map) * feetPerSquare
    : pathCostFt(token.position, straightPath(token.position, to), {
      feetPerSquare,
      diagonalRule: map.diagonalRule === 'alternating' ? 'alternating' : 'flat',
      difficult,
      costly: dear,
      size: token.size,
      slowed: moveIsSlowed(moving, speeds, token.conditions),
    }));
  let feet = 0;
  let turn = '';
  // From here on nothing waits: the turn, the feet left and the feet added are one step.
  const counted = changeEconomy(campaignId, token.id, (e) => {
    const state = getState(campaignId);
    // The turn passed while this read: the move is no longer its own.
    if (state.currentTokenId !== token.id) return null;
    feet = Math.round(cost(e.moving, terrain));
    if (feet <= 0) return null;
    turn = turnOf(state);
    const speed = turnSpeed(speeds, e.moving);
    const left = speed === null ? Infinity : Math.max(0, movementBudgetFt(speed, e) - e.movementFt);
    if (feet > left) {
      const around = feet > Math.round(cost(e.moving, new Set(), new Map())) ? '. Difficult terrain on the straight line costs double, shorter steps can go around it' : '';
      return `That is ${feet} ft, ${left} ft left this turn${around}`;
    }
    return { ...e, movementFt: Math.min(10000, e.movementFt + feet) };
  });
  if (!counted.ok) return getState(campaignId).combatants.some((c) => c.tokenId === token.id) ? { refused: counted.error } : free;
  return { reserved: turn ? { campaignId, tokenId: token.id, feet, turn } : null };
}

/** Give back the feet of a move whose write failed, unless its turn is over (the next one starts at nothing). */
export function releaseMove(move: ReservedMove | null): void {
  if (!move || turnOf(getState(move.campaignId)) !== move.turn) return;
  changeEconomy(move.campaignId, move.tokenId, (e) => ({ ...e, movementFt: Math.max(0, e.movementFt - move.feet) }));
}

/** Each of these combatants' budget this turn by token id, null for an unknown speed. Undefined while the campaign's movement rule is off. */
export async function budgetsOf(campaignId: string, state: CombatState, tokens: readonly Token[], settings: { automation?: unknown; rules?: unknown } | null): Promise<Map<string, number | null> | undefined> {
  if (!state.active || movementRule(settings?.automation) === 'manual') return undefined;
  const entries = new Map(state.combatants.map((c) => [c.tokenId, c]));
  const speeds = await speedsOfTokens(prisma, campaignId, tokens.filter((t) => entries.has(t.id)), settings?.rules);
  return new Map([...speeds].map(([id, s]) => {
    const economy = economyOf(entries.get(id)!);
    const speed = turnSpeed(s, economy.moving);
    return [id, speed === null ? null : movementBudgetFt(speed, economy)];
  }));
}

let unhook: (() => void) | null = null;

/** A combatant's sheet changed: its speed may have, so the order goes out again with the budget as it is now. Once per process. */
export function registerMovementHooks(): void {
  if (unhook) return;
  unhook = onCharacterUpdated(({ campaignId, characterId }) => {
    const state = getState(campaignId);
    if (!state.active || !state.combatants.some((c) => c.characterId === characterId)) return;
    inBackground('the movement budget after a sheet change', () => resendInitiative(campaignId));
  });
}
