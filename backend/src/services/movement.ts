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
 * - Nonmagical difficult terrain costs a creature with Land's Stride nothing more (creatureSpeeds.ts `strides`): the painted
 *   squares, other creatures' spaces, and an area no spell made (utils/areaGeometry.ts areaIsMagical).
 * - Another creature's space is difficult terrain on the way and no place to
 *   end a move (SRD 5.1, Moving Around Other Creatures; standsInTheWay). It
 *   costs only where no way round it is as short (cheapestCostFt). The
 *   way is never refused: the server knows only where it starts and ends. What
 *   a player is not sent never refuses them and costs nobody, since every
 *   player reads the feet moved; the GMs are told instead (`told`, tellMove).
 * - A change of height costs its feet, added to those along the ground.
 * - Each move is of a kind (`economy.moving`; creatureSpeeds.ts moveKinds):
 *   what is left for it is that speed less the feet moved already, and a move
 *   another speed of the creature allows is counted as that one. Nothing
 *   chosen is any of its speeds.
 * - Climbing or swimming (`economy.moving`, set from the token card) without
 *   a climbing or swimming speed costs 1 extra foot per foot, on top of
 *   difficult terrain (utils/movementCost.ts moveIsSlowed, moveMultiplier).
 * - A grappler that takes its creature along pays double for each foot, so
 *   on difficult terrain four times (services/drag.ts); the creature nothing.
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
import { hexDistance, isHexGrid, squareOrigin, straightDirection, tokenCentre, type GridFrame } from '../utils/tokenCentre';
import { targetContext } from '../utils/rules/targetContext';
import type { FogState } from '../types/walls';
import { GRID_FRAME_SELECT } from '../validators/maps';
import { cellKey, cheapestCostFt, difficultCellSet, movementBudgetFt, movementRule, pathCostFt, straightPath, type MoveMode, type MoveRules } from '../utils/movementCost';
import { readTokens } from '../utils/prisma-json';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import { coupledIds } from '../utils/mounts';
import { currentHpInPlay } from '../utils/characterHp';
import { sheetIsDead } from '../utils/rules/hitPoints';
import { sheetAsRead } from '../legacy/sheetConversion';
import { FogTooLargeError, loadFogState, type Token } from '../websocket/shared';
import { areaDifficultCells, areaIsMagical, areaMovementCosts } from '../utils/areaGeometry';
import { frameOf } from './areaZones';
import { economyOf, getState, type CombatState, type StraightWalk, type TurnEconomy } from '../websocket/initiativeState';
import { onCharacterUpdated } from '../websocket/utils';
import { inBackground } from '../utils/backgroundWork';
import { moveKinds, readMovers, turnSpeed, type Mover } from './creatureSpeeds';
import { changeEconomy, surpriseRefusal } from './turnEconomy';
import { resendInitiative } from './initiative';
import { overlaps } from './forcedMove';
import { formCreatureOf } from './transform';
import { forgetFlyers, noticeFalls, tellGms } from './falls';
import { seenBy } from './effects';
import type { ReachMap } from './reactions';

/** Feet counted for a move that is about to be written; releaseMove gives them back. */
export interface ReservedMove { campaignId: string; tokenId: string; feet: number; turn: string; /** The speed it was counted by. */ kind: MoveMode; /** The straight walk before it. */ was?: StraightWalk }

/**
 * The straight walk after a move (rules/effects/bonusAttacks.ts, "in a straight line"): on from the one before where it goes
 * the same way from where that one ended, with no attack or cast between; else this move alone. None where the server cannot
 * read the move as one straight line: it is told where a drop starts and ends, so only along a row, a column, a diagonal
 * or a hex axis, and with no change of height.
 */
export function straightWalk(before: StraightWalk | undefined, move: { from: { x: number; y: number }; to: { x: number; y: number }; feet: number; level: boolean }, frame: GridFrame, acts: number): StraightWalk | undefined {
  const step = move.level ? straightDirection(move.from, move.to, frame) : null;
  if (!step) return undefined;
  const on = !!before && before.acts === acts && before.step.x === step.x && before.step.y === step.y && before.at.x === move.from.x && before.at.y === move.from.y;
  return { step, feet: move.feet + (on ? before.feet : 0), at: { ...move.to }, acts };
}
/** The economy with that walk, or with none. */
function withWalk({ straight: _before, ...e }: TurnEconomy, walk: StraightWalk | undefined): TurnEconomy {
  return { ...e, ...(walk && { straight: walk }) };
}

const turnOf = (state: CombatState) => `${state.round}/${state.currentTokenId}`;

/**
 * What one player has of the table: `sent` the tokens they are sent, `shown` those of them the map's manual fog leaves on
 * their screen. The fog is laid over the map by their page, which holds the token under it.
 */
interface Shown { sent: ReadonlySet<string>; shown: ReadonlySet<string> }

/** What a move is judged by besides the map, read before its lock (moveSight). */
export interface MoveSight {
  /** Null for the GM, who is sent everything. */
  mover: Shown | null;
  players: readonly Shown[];
  /** The tokens of dead creatures, bodies in nobody's way. */
  dead: ReadonlySet<string>;
  /** The acting creature may stop in another's space (entersSpaces). */
  enters: boolean;
}

const traitText = (statBlock: unknown): string => {
  const { traits, actions } = (statBlock ?? {}) as { traits?: unknown; actions?: unknown };
  return JSON.stringify([traits, actions]) ?? '';
};
/** Whether a stat block lets its creature stop in another's space (SRD 5.1: Swarm, Air, Fire and Water Form, a cube's Engulf). */
const entersSpaces = (statBlock: unknown): boolean => /can (?:enter|occupy) (?:a hostile creature['’]s|another creature['’]s|Large or smaller creatures['’]) space/i.test(traitText(statBlock));
/** Whether a stat block lets others stop in its creature's space (Swarm, Ooze Cube). */
const sharesSpace = (statBlock: unknown): boolean => /occupy another creature['’]s space and vice versa|other creatures can enter the space/i.test(traitText(statBlock));

/** The tokens the map's manual fog covers for a player who does not control them, by the square the page asks (frontend map/coords.ts tokenFogCell). */
export function underFog(map: GridFrame & { fogEnabled: boolean; fogData: unknown }, tokens: readonly Token[]): Set<string> {
  if (!map.fogEnabled) return new Set();
  let revealed: readonly boolean[] = [];
  try {
    revealed = loadFogState(map, map.fogData as FogState | null).revealed;
  } catch (error) {
    // A map too large for fog has nothing revealed: its players' whole screen is covered.
    if (!(error instanceof FogTooLargeError)) throw error;
  }
  return new Set(tokens.filter((t) => {
    if (isHexGrid(map)) {
      const [at, o] = [tokenCentre(t, map), squareOrigin(map)];
      const cell = (px: number, count: number) => Math.min(Math.max(Math.floor(px / map.gridSize), 0), count - 1);
      return !revealed[cell(at.y - o.y, map.height) * map.width + cell(at.x - o.x, map.width)];
    }
    const { width, height } = footprint(t);
    const [col, up] = [Math.ceil(t.position.x + width / 2) - 1, Math.ceil(t.position.y + height / 2) - 1];
    return !revealed[(map.height - 1 - up) * map.width + col];
  }).map((t) => t.id));
}

/** `underFog` of the map the campaign is showing, the only one a player is sent. */
export async function underFogNow(campaignId: string): Promise<Set<string>> {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, select: { currentMapId: true } });
  const map = campaign?.currentMapId
    ? await prisma.map.findFirst({ where: { id: campaign.currentMapId, campaignId }, select: { tokens: true, ...GRID_FRAME_SELECT, fogEnabled: true, fogData: true } })
    : null;
  return map ? underFog(map, readTokens(map.tokens)) : new Set();
}

type Sheets = ReadonlyMap<string, { hp?: unknown } | null>;

/** The sheets of these tokens' characters, by character id. */
async function sheetsOf(campaignId: string, tokens: readonly Token[]): Promise<Sheets> {
  const ids = tokens.flatMap((t) => (t.characterId ? [t.characterId] : []));
  const characters = await prisma.character.findMany({ where: { campaignId, id: { in: ids } }, select: { id: true, gameSystem: true, data: true } });
  return new Map(characters.map((c) => [c.id, sheetAsRead(c.gameSystem, c.data) as { hp?: unknown } | null]));
}

/** The tokens of dead creatures. At 0 hit points a creature dies; a player's own is unconscious until its death saves say so. */
const deadAmong = (tokens: readonly Token[], sheets: Sheets): Set<string> => new Set(tokens.filter((t) => {
  const sheet = t.characterId ? sheets.get(t.characterId) : undefined;
  if (sheet && sheetIsDead(sheet)) return true;
  const hp = sheet ? currentHpInPlay(sheet.hp) : t.hp && t.hp.max > 0 ? t.hp.current : null;
  return t.type !== 'player' && hp !== null && hp <= 0;
}).map((t) => t.id));

/** The bodies among these tokens, which stand in nobody's way (services/drag.ts). */
export const deadTokens = async (campaignId: string, tokens: readonly Token[]): Promise<ReadonlySet<string>> => deadAmong(tokens, await sheetsOf(campaignId, tokens));

/**
 * Read what a member's move of the acting creature is judged by besides the map: who is sent which creature now, before
 * the move, and which of them are dead. `moving`: the tokens it moves. Null outside a fight and where the acting creature is
 * not among them. Read before the map is locked: the reads would each wait for
 * a connection the queued drops hold.
 */
export async function moveSight(campaignId: string, mapId: string, by: { userId?: string; role?: string }, moving: readonly string[]): Promise<MoveSight | null> {
  const state = getState(campaignId);
  if (!state.active || !state.currentTokenId) return null;
  const map = await prisma.map.findFirst({ where: { id: mapId, campaignId }, select: { tokens: true, ...GRID_FRAME_SELECT, fogEnabled: true, fogData: true, campaign: { select: { automation: true } } } });
  const tokens = readTokens(map?.tokens);
  const acting = tokens.find((t) => t.id === state.currentTokenId);
  if (!map || !acting || !moving.some((id) => coupledIds(tokens, id).includes(acting.id)) || movementRule(map.campaign.automation) === 'manual') return null;
  const members = await prisma.campaignMembership.findMany({ where: { campaignId, role: { not: 'GM' } }, select: { userId: true, role: true } });
  const [seen, sheets] = await Promise.all([seenBy(campaignId, members), sheetsOf(campaignId, tokens)]);
  const own = acting.characterId ? sheets.get(acting.characterId) : undefined;
  const fogged = underFog(map, tokens);
  const shown = new Map([...seen].map(([userId, s]): [string, Shown] => [userId, { sent: s.sent, shown: new Set([...s.sent].filter((id) => s.controlled.has(id) || !fogged.has(id))) }]));
  return {
    mover: by.role === 'GM' ? null : shown.get(by.userId ?? '') ?? { sent: new Set(), shown: new Set() },
    players: [...shown.values()],
    dead: deadAmong(tokens, sheets),
    enters: entersSpaces(own ? (await formCreatureOf(own))?.statBlock ?? acting.statBlock : acting.statBlock),
  };
}

const footprint = (t: Pick<Token, 'size'>) => ({ width: t.size?.width ?? 1, height: t.size?.height ?? 1 });

/** Whether two creatures' spaces meet in height: each as tall as it is wide. */
export function sameHeight(a: Token, b: Token, feetPerSquare: number): boolean {
  const [low, high] = (a.elevation ?? 0) <= (b.elevation ?? 0) ? [a, b] : [b, a];
  return (high.elevation ?? 0) - (low.elevation ?? 0) < Math.max(1, low.size?.width ?? 1, low.size?.height ?? 1) * feetPerSquare;
}

/** The creatures whose space the mover (as it will stand) has to do with: not its mount or riders, nor another rider of its mount, no dead one, none moved with it. */
function standsInTheWay(mover: Token, before: readonly Token[], after: readonly Token[], dead: ReadonlySet<string>, feetPerSquare: number): Token[] {
  const was = new Map(before.map((t) => [t.id, t.position]));
  return after.filter((t) => {
    const from = was.get(t.id);
    return t.id !== mover.id && t.type !== 'object' && t.layer === mover.layer && t.mountedOn !== mover.id && mover.mountedOn !== t.id && !(mover.mountedOn && t.mountedOn === mover.mountedOn) && !dead.has(t.id)
      && !!from && from.x === t.position.x && from.y === t.position.y && sameHeight(mover, t, feetPerSquare);
  });
}

/** Whether the player who controls the mover may stop on this one: both their own and either Tiny (a familiar on the shoulder, whichever of the two moves). */
const ownTiny = (mover: Token, t: Token, map: ReachMap): boolean =>
  !!t.controlledBy && t.controlledBy === mover.controlledBy && [targetContext(mover, t, { ...map, tokens: [] }), targetContext(t, mover, { ...map, tokens: [] })].some((c) => c.size === 'Tiny');

/** The squares a creature stands on, as difficult terrain is kept (cellKey). */
function cellsOf(t: Token): string[] {
  const { width, height } = footprint(t);
  const cells: string[] = [];
  for (let x = Math.floor(t.position.x); x < t.position.x + width; x++) for (let y = Math.floor(t.position.y); y < t.position.y + height; y++) cells.push(cellKey({ x, y }));
  return cells;
}

/** What the GMs are told of a move once it is written: a creature in its way that a player is not sent. */
export interface MoveNotice { tokenId: string; text: string }

export const SPACE_TAKEN = 'Another creature stands there: a move cannot end in its space';
/** What a player reads where only something the DM keeps to themselves stops the move (as services/turnEconomy.ts `It cannot act now`). */
const MOVE_STOPPED = 'It cannot move there now';

/**
 * Check the acting combatant's move against its budget and count it, in one
 * step. `before` and `after` are the map's tokens under its lock, around the
 * write. `refused` says why the move may not be written: nothing of it may
 * then happen, the tokens moved with it included. `reserved` is null where
 * the move costs nothing. `sight` is moveSight's, read before the lock.
 * `told` is what the GMs are to hear once it is written (tellMove).
 * `drag`: the grappled creatures it takes along, moved in `after` already
 * (services/drag.ts); one of them pays nothing on its own turn either.
 */
export async function reserveMove(tx: Prisma.TransactionClient, campaignId: string, mapId: string, before: readonly Token[], after: readonly Token[], sight: MoveSight | null, drag?: { ids: readonly string[]; halved: boolean }): Promise<{ refused: string } | { reserved: ReservedMove | null; told?: MoveNotice }> {
  const free = { reserved: null };
  const tokenId = getState(campaignId).active ? getState(campaignId).currentTokenId : null;
  const token = before.find((t) => t.id === tokenId);
  const next = after.find((t) => t.id === tokenId);
  if (!token || !next || token.mountedOn || drag?.ids.includes(token.id)) return free;
  const to = next.position;
  const shifted = token.position.x !== to.x || token.position.y !== to.y;
  const climbedFt = Math.abs((next.elevation ?? 0) - (token.elevation ?? 0));
  if (!shifted && climbedFt === 0) return free;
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
  const walkedFt = Math.round(isHexGrid(map)
    ? hexDistance(token.position, to, map) * (map.feetPerSquare || 5)
    : pathCostFt(token.position, straightPath(token.position, to), { feetPerSquare: map.feetPerSquare || 5, diagonalRule: map.diagonalRule === 'alternating' ? 'alternating' : 'flat', difficult: new Set(), costly: new Map(), size: token.size, slowed: false }));
  const walk = (e: TurnEconomy) => straightWalk(e.straight, { from: token.position, to, feet: walkedFt, level: climbedFt === 0 }, map, e.counted?.length ?? 0);
  if (movementRule(map.campaign.automation) === 'manual') {
    // No feet are counted, but a straight walk is read all the same. The order is sent again as after a counted move: a change of it stops a send still under way.
    let was: StraightWalk | undefined;
    let own = false;
    const kept = changeEconomy(campaignId, token.id, (e) => {
      if (getState(campaignId).currentTokenId !== token.id) return null;
      own = true;
      was = e.straight;
      return withWalk(e, walk(e));
    });
    return kept.ok && own ? { reserved: { campaignId, tokenId: token.id, feet: 0, turn: turnOf(getState(campaignId)), kind: 'walk', ...(was && { was }) } } : free;
  }
  const mover = (await readMovers(tx, campaignId, [token], map.campaign.rules)).get(token.id)!;
  const { strides } = mover;
  const feetPerSquare = map.feetPerSquare || 5;
  const hex = isHexGrid(map);

  // Other creatures' spaces.
  const others = sight ? standsInTheWay(next, before, after, sight.dead, feetPerSquare) : [];
  const meets = (at: { x: number; y: number }, t: Token) => (hex ? hexDistance(at, t.position, map) === 0 : overlaps(at, footprint(token), t.position, footprint(t)));
  const shownTo = (player: Shown, t: Token) => t.visible !== false && player.shown.has(t.id);
  // One it stood in already is left as it is while the token only rises or sinks.
  const inTheEnd = sight && !sight.enters
    ? others.filter((t) => !sharesSpace(t.statBlock) && !ownTiny(token, t, { feetPerSquare }) && meets(to, t) && (shifted || !sameHeight(token, t, feetPerSquare)))
    : [];
  if (inTheEnd.some((t) => !sight!.mover || shownTo(sight!.mover, t)) && getState(campaignId).currentTokenId === token.id) return { refused: SPACE_TAKEN };
  const way = straightPath(token.position, to);
  const crossed = hex ? [] : others.filter((t) => way.some((cell) => meets(cell, t)));
  // The feet moved are read by every player who is sent the mover, in the fog too: a creature one of them does not see would show in them.
  const readers = sight ? [...sight.players.filter((p) => p.sent.has(token.id)), ...(sight.mover ? [sight.mover] : [])] : [];
  const counts = (t: Token) => readers.every((p) => shownTo(p, t));
  const names = (list: Token[]) => list.map((t) => tokenDisplayName(t)).join(', ');
  const uncounted = crossed.filter((t) => !counts(t) && !inTheEnd.includes(t));
  const text = [
    ...(inTheEnd.length ? [`ends in the space of ${names(inTheEnd)}, which its player does not see: the move was not refused`] : []),
    ...(uncounted.length ? [`crosses the space of ${names(uncounted)}, which not every player sees: no extra feet were counted`] : []),
  ].map((line) => `${tokenDisplayName(token)} ${line}.`).join(' ');
  const done = (reserved: ReservedMove | null) => ({ reserved, ...(text && { told: { tokenId: token.id, text } }) });

  const frame = frameOf(map, map.campaign.gameSystem, map.campaign.rules);
  const areas = strides ? map.areas.filter(areaIsMagical) : map.areas;
  const terrain = new Set([...(strides ? [] : difficultCellSet(map.difficultCells)), ...areaDifficultCells(areas, frame)]);
  const inTheWay = !strides && crossed.some(counts) ? new Set([...terrain, ...others.filter(counts).flatMap(cellsOf)]) : null;
  const costly = areaMovementCosts(areas, frame);
  // shortcut: the drop says only where the move ends, so the straight line is counted; a walk around difficult terrain counts as if through it until the drag's path reaches the server.
  const rulesOf = (slowed: boolean, difficult: ReadonlySet<string>, dear: ReadonlyMap<string, number>): MoveRules =>
    ({ feetPerSquare, diagonalRule: map.diagonalRule === 'alternating' ? 'alternating' : 'flat', difficult, costly: dear, size: token.size, slowed });
  const cost = (slowed: boolean, difficult: ReadonlySet<string>, dear: ReadonlyMap<string, number> = costly) => {
    if (hex) return Math.round(hexDistance(token.position, to, map) * feetPerSquare + climbedFt);
    return Math.round(pathCostFt(token.position, way, rulesOf(slowed, difficult, dear)) + climbedFt * (slowed ? 2 : 1));
  };
  // The move's own cost. Creatures on the line add to it only what no way round them saves; never less than the line without them.
  const ownCost = (slowed: boolean) => {
    const plain = cost(slowed, terrain);
    if (hex || !inTheWay) return plain;
    const through = cost(slowed, inTheWay);
    const up = climbedFt * (slowed ? 2 : 1);
    return Math.max(plain, Math.round(cheapestCostFt(token.position, to, rulesOf(slowed, inTheWay, costly), map, through - up) + up));
  };
  // SRD 5.1, Grappling: the speed is halved while it drags, so whatever a foot costs costs double.
  const times = drag?.halved ? 2 : 1;
  const moveCost = (slowed: boolean) => ownCost(slowed) * times;
  let feet = 0;
  let turn = '';
  let kind: MoveMode = 'walk';
  let was: StraightWalk | undefined;
  // From here on nothing waits: the turn, the feet left and the feet added are one step.
  const counted = changeEconomy(campaignId, token.id, (e) => {
    const state = getState(campaignId);
    // The turn passed while this read: the move is no longer its own.
    if (state.currentTokenId !== token.id) return null;
    const usedOf = ({ speeds, conditions }: Pick<Mover, 'speeds' | 'conditions'>) => {
      const kinds = moveKinds(speeds, e.moving, conditions).map((k) => {
        const left = k.speed === null ? Infinity : Math.max(0, movementBudgetFt(k.speed, e) - e.movementFt);
        return { ...k, feet: moveCost(k.slowed), left };
      });
      // The first that reaches; where none does, the one that comes nearest is the one refused.
      return kinds.find((k) => k.feet <= k.left) ?? kinds.reduce((best, k) => (k.left - k.feet > best.left - best.feet ? k : best));
    };
    const used = usedOf(mover);
    ({ feet, kind } = used);
    if (feet <= 0) return null;
    turn = turnOf(state);
    if (feet > used.left) {
      // A player reads the feet they know of; where only something the DM hides stops the move, no more than that.
      const said = sight?.mover ? usedOf(mover.told) : used;
      if (said.feet <= said.left) return MOVE_STOPPED;
      const dragging = times > 1 ? '. Dragging a creature costs double' : '';
      const around = said.feet > cost(said.slowed, new Set(), new Map()) * times ? '. Difficult terrain on the straight line costs double, shorter steps can go around it' : '';
      return `That is ${said.feet} ft, ${said.left} ft left this turn${dragging}${around}`;
    }
    was = e.straight;
    return withWalk({ ...e, movementFt: Math.min(10000, e.movementFt + feet) }, walk(e));
  });
  if (!counted.ok) return getState(campaignId).combatants.some((c) => c.tokenId === token.id) ? { refused: counted.error } : free;
  return done(turn ? { campaignId, tokenId: token.id, feet, turn, kind, ...(was && { was }) } : null);
}

/** Tell the GMs what a move that is written now met and its player is not to know (reserveMove's `told`). */
export async function tellMove(campaignId: string, told: MoveNotice | undefined): Promise<void> {
  if (told) await tellGms(campaignId, 'Movement', told.text, told.tokenId);
}

/** Give back the feet of a move whose write failed, unless its turn is over (the next one starts at nothing). */
export function releaseMove(move: ReservedMove | null): void {
  if (!move || turnOf(getState(move.campaignId)) !== move.turn) return;
  changeEconomy(move.campaignId, move.tokenId, (e) => withWalk({ ...e, movementFt: Math.max(0, e.movementFt - move.feet) }, move.was));
}

type Budgets = Map<string, Pick<TurnEconomy, 'budgetFt' | 'walkFt' | 'strides'>>;

/** Each of these combatants' budget this turn and its walking speed by token id, null for an unknown speed: `gm` the true ones, `told` without what only the DM knows (Mover). Undefined while the campaign's movement rule is off. A flyer that cannot stay up is told of here (services/falls.ts). */
export async function budgetsOf(campaignId: string, state: CombatState, tokens: readonly Token[], settings: { automation?: unknown; rules?: unknown } | null): Promise<{ gm: Budgets; told: Budgets } | undefined> {
  if (!state.active || movementRule(settings?.automation) === 'manual') {
    forgetFlyers(campaignId);
    return undefined;
  }
  const entries = new Map(state.combatants.map((c) => [c.tokenId, c]));
  const fighting = tokens.filter((t) => entries.has(t.id));
  const movers = await readMovers(prisma, campaignId, fighting, settings?.rules);
  noticeFalls(campaignId, fighting, movers);
  const budgets = (of: (mover: Mover) => Pick<Mover, 'speeds' | 'strides'>): Budgets => new Map([...movers].map(([id, mover]) => {
    const { speeds: s, strides } = of(mover);
    const economy = economyOf(entries.get(id)!);
    const speed = turnSpeed(s, economy.moving);
    return [id, { budgetFt: speed === null ? null : movementBudgetFt(speed, economy), walkFt: s.walk, ...(strides && { strides: true as const }) }];
  }));
  return { gm: budgets((m) => m), told: budgets((m) => m.told) };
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
