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
 *   the feet per hex,  terrain (and climbing or swimming) not counted.
 * - Climbing or swimming (`economy.moving`, set from the token card) without
 *   a climbing or swimming speed costs 1 extra foot per foot, on top of
 *   difficult terrain (utils/movementCost.ts moveIsSlowed, moveMultiplier):
 *   the speed is the stat block's ("climb 30 ft.") or a sheet effect's
 *   (`speed.climb`; creatureSpeeds).
 *
 * The budget is only shown (the speed, doubled while `dashed`;
 * utils/movementCost.ts movementBudgetFt): a move past it is allowed and
 * counted. The count can be put right by hand (`economy.set` movementFt).
 */

import type { Server } from 'socket.io';
import { prisma } from '../config/database';
import { readTokens } from '../utils/prisma-json';
import { hexDistance, isHexGrid } from '../utils/tokenCentre';
import { difficultCellSet, moveIsSlowed, pathCostFt, straightPath } from '../utils/movementCost';
import { sheetAsRead } from '../legacy/sheetConversion';
import { conditionSpeed, exhaustionRuleOf, fifthEditionSpeed } from '../utils/rules/fifthEdition';
import { npcSpeedOf, npcWalkSpeed, sheetHasSpeed, sheetModifiers } from '../utils/rules/effects';
import type { Token } from '../websocket/shared';
import { areaDifficultCells } from '../utils/areaGeometry';
import { frameOf } from './areaZones';
import { economyOf, getState } from '../websocket/initiativeState';
import { getSocketInstance } from '../websocket/utils';
import { onTokenMoved, type TokenMovedEvent } from './tokenMoved';
import { changeEconomy } from './turnEconomy';
import { resendInitiativeState } from './initiative';

/** What moving costs a creature: its walking speed (null: unknown), and whether it has a climbing and a swimming speed. */
export interface CreatureSpeeds { walk: number | null; climb: boolean; swim: boolean }

const feetOf = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null);

/**
 * A token's speeds as the table reads them: a 5E character's sheet (its walking speed with the campaign's exhaustion
 * rule and a grappled or restrained condition counted, fifthEdition.ts; a climbing or swimming speed from its
 * effects), a Fantasy d20 sheet's land speed, else the token's stat block ("30 ft., climb 30 ft."). The token's own
 * conditions make the walking speed 0 too (a creature without a sheet carries them there).
 */
export async function creatureSpeeds(campaignId: string, token: Pick<Token, 'characterId' | 'conditions' | 'statBlock'>, rules: Record<string, unknown> = {}): Promise<CreatureSpeeds> {
  const character = token.characterId
    ? await prisma.character.findFirst({ where: { id: token.characterId, campaignId }, select: { gameSystem: true, data: true } })
    : null;
  if (character?.gameSystem === 'FIFTH_EDITION') {
    const sheet = sheetAsRead(character.gameSystem, character.data);
    const mods = sheetModifiers(sheet);
    const walk = feetOf(fifthEditionSpeed(sheet, exhaustionRuleOf(rules), mods).value ?? (sheet as { speed?: unknown } | null)?.speed);
    return { walk: walk === null ? null : conditionSpeed(walk, token.conditions), climb: sheetHasSpeed(mods, 'climb'), swim: sheetHasSpeed(mods, 'swim') };
  }
  if (character?.gameSystem === 'FANTASY_D20') {
    const land = feetOf(((character.data as { speed?: { land?: unknown } } | null)?.speed)?.land);
    return { walk: land === null ? null : conditionSpeed(land, token.conditions), climb: false, swim: false };
  }
  const speed = (token.statBlock as { speed?: unknown } | null | undefined)?.speed;
  const walk = npcWalkSpeed(speed);
  return { walk: walk === null ? null : conditionSpeed(walk, token.conditions), climb: (npcSpeedOf(speed, 'climb') ?? 0) > 0, swim: (npcSpeedOf(speed, 'swim') ?? 0) > 0 };
}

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
  const entry = state.combatants.find((c) => c.tokenId === event.tokenId);
  const moving = entry ? economyOf(entry).moving : undefined;
  const speeds = moving ? await creatureSpeeds(event.campaignId, token) : null;
  const slowed = !!speeds && moveIsSlowed(moving, { climb: speeds.climb ? 1 : 0, swim: speeds.swim ? 1 : 0 });
  // shortcut: `event.path` is never set yet (token.move.end sends only the drop), so the straight line is counted; a walk around difficult terrain counts as if through it until the drag's path reaches the server.
  const feet = isHexGrid(map)
    ? hexDistance(event.from, event.to, map) * feetPerSquare
    : pathCostFt(event.from, event.path ?? straightPath(event.from, event.to), {
      feetPerSquare,
      diagonalRule: map.diagonalRule === 'alternating' ? 'alternating' : 'flat',
      // shortcut: Plant Growth's overgrowth costs 4 squares a square and Spike Growth deals 2d4 per 5 ft moved; both count as plain difficult terrain (double) here, upgrade when an area can carry its own cost.
      difficult: new Set([...difficultCellSet(map.difficultCells), ...areaDifficultCells(map.areas, frameOf(map, map.campaign?.gameSystem))]),
      size: token.size,
      slowed,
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
