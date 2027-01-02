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
 * - A rider carried by its mount moves nothing itself. Where it leads that mount (services/riding.ts) the move on its turn is the
 *   mount's: counted on the mount's speed and its own economy. Getting on or off costs half the speed, once a turn (reserveRide).
 * - A teleport costs no movement, nor does a token the GM puts somewhere over
 *   REST or with "Place anyway" (token.move.end `placeAnyway`).
 * - Each square costs the map's feet per square, double where the token's
 *   footprint enters a square the DM painted as difficult terrain
 *   (`Map.difficultCells`, utils/movementCost.ts) or a square whose centre
 *   lies in an area with difficult terrain for everyone (Spike Growth, Web;
 *   utils/areaGeometry.ts areaDifficultCells), four times in a square of an
 *   area whose foot costs 4 (Plant Growth, Wall of Thorns: `movementCost`,
 *   areaMovementCosts). A hex map counts hexes the
 *   same way, a token of any size on one of them.
 * - Nonmagical difficult terrain costs a creature with Land's Stride nothing more (creatureSpeeds.ts `strides`): the painted
 *   squares, other creatures' spaces, and an area no spell made (utils/areaGeometry.ts areaIsMagical).
 *   One kind of it alone, as a feature says (`free`): a spell's, creatures' spaces, an area by its name.
 * - The way is the cheapest one, square by square (cheapestWay): the drop says only where it ends. Round difficult terrain
 *   where that is no dearer, and round or through other creatures (SRD 5.1, Moving Around Other Creatures; utils/moveSpaces.ts):
 *   a space costs as difficult terrain and is no place to end a move, and a foe's cannot be passed but by one two sizes larger
 *   or smaller. A move that no way leads to with the feet left is refused. What a player is not sent never refuses them and
 *   costs nobody, since every player reads the feet moved, nor does a side some player is not told of (MoveSight `foes`);
 *   the GMs are told instead (`told`, tellMove). Walls refuse no move; in 5E on a square grid a diagonal past a wall
 *   corner counts two squares, and a way round never steps through one (utils/movementCost.ts wallSteps). Neither for a
 *   creature that flies or has Incorporeal Movement.
 * - What makes each foot cost more and only the DM knows (a hidden Prone) adds no feet either, and the GMs are told.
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
import { GRID_FRAME_SELECT } from '../validators/maps';
import { prisma } from '../config/database';
import { hexDistance, isHexGrid, straightDirection, type GridFrame, type GridType } from '../utils/tokenCentre';
import { type CreatureSize } from '../utils/rules/targetContext';
import { creatureSpaces, entersSpaces, ownTiny, sameHeight, sharesSpace, standsInTheWay } from '../utils/moveSpaces';
import { opposed } from '../utils/rules/effects/aura';
import { cheapestWay, difficultCellSet, isFreeArea, moveIsSlowed, movementBudgetFt, movementRule, pathCostFt, standUpSpeedFt, straightPath, wallSteps, type Cell, type MoveMode, type MoveRules } from '../utils/movementCost';
import { readTokens } from '../utils/prisma-json';
import { tokenDisplayName } from '../utils/tokenDisplayName';
import { coupledIds, ledMount } from '../utils/mounts';
import { currentHpInPlay } from '../utils/characterHp';
import { sheetIsDead } from '../utils/rules/hitPoints';
import { sheetAsRead } from '../legacy/sheetConversion';
import { type Token } from '../websocket/shared';
import { areaDifficultCells, areaIsMagical, areaMovementCosts, areaWalls } from '../utils/areaGeometry';
import { frameOf } from './areaZones';
import { storedWalls } from './doorLocks';
import { economyOf, getState, type CombatState, type StraightWalk, type TurnEconomy } from '../websocket/initiativeState';
import { onCharacterUpdated } from '../websocket/utils';
import { inBackground } from '../utils/backgroundWork';
import { moveKinds, readMovers, turnSpeed, type Mover } from './creatureSpeeds';
import { sizeEffectsOnAll } from './effectSize';
import { changeEconomy, sizeBySheet, surpriseRefusal } from './turnEconomy';
import { resendInitiative } from './initiative';
import { overlaps } from './forcedMove';
import { formCreatureOf } from './transform';
import { traitNamed } from '../utils/creatureForms';
import { forgetFlyers, noticeFalls, tellGms } from './falls';
import { ridesByRules } from './riding';
import { noticeRiders } from './unseating';
import { seenBy } from './effects';
// A cycle (reactions.ts reaches this file), used at call time only.
import { withinReach } from './reactions';
import { sidesKnownTo, sidesOf } from './sides';

/** Feet counted for a move that is about to be written; releaseMove gives them back. */
export interface ReservedMove { campaignId: string; tokenId: string; feet: number; turn: string; /** The speed it was counted by. */ kind: MoveMode; /** The straight walk before it. */ was?: StraightWalk; /** It was the getting on or off a mount. */ rode?: true }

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

/** The turn now, as a move's feet are counted to it. */
export const turnOf = (state: CombatState) => `${state.round}/${state.currentTokenId}`;

/** The tokens one player is sent (services/effects.ts seenBy): none under the map's painted fog but their own. */
type Shown = ReadonlySet<string>;

/** What a move is judged by besides the map, read before its lock (moveSight). */
export interface MoveSight {
  /** Null for the GM, who is sent everything. */
  mover: Shown | null;
  players: readonly Shown[];
  /** The tokens of dead creatures, bodies in nobody's way. */
  dead: ReadonlySet<string>;
  /** The acting creature may stop in another's space (entersSpaces). */
  enters: boolean;
  /** The acting creature's foes by what every player who is sent it knows of the sides, so a refusal tells none of them a new one. */
  foes: ReadonlySet<string>;
  /** The sizes of the acting creature and its foes. */
  sizes: ReadonlyMap<string, CreatureSize | null>;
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
  const map = await prisma.map.findFirst({ where: { id: mapId, campaignId }, select: { tokens: true, ...GRID_FRAME_SELECT, feetPerSquare: true, campaign: { select: { automation: true } } } });
  const tokens = readTokens(map?.tokens);
  const onTurn = tokens.find((t) => t.id === state.currentTokenId);
  const led = ledMount(tokens, onTurn?.id ?? null);
  const acting = led && await ridesByRules(campaignId) ? led : onTurn;
  if (!map || !acting || !moving.some((id) => coupledIds(tokens, id).includes(acting.id)) || movementRule(map.campaign.automation) === 'manual') return null;
  const members = await prisma.campaignMembership.findMany({ where: { campaignId, role: { not: 'GM' } }, select: { userId: true, role: true } });
  const [seen, sheets, sides] = await Promise.all([seenBy(campaignId, members), sheetsOf(campaignId, tokens), sidesOf(campaignId, tokens)]);
  const grid = { ...map, tokens, gridType: map.gridType as Parameters<typeof sizeBySheet>[4]['gridType'] };
  const own = acting.characterId ? sheets.get(acting.characterId) : undefined;
  const shown = new Map([...seen].map(([userId, s]): [string, Shown] => [userId, s.sent]));
  const readers = [...shown].filter(([userId, sent]) => sent.has(acting.id) || userId === by.userId).map(([userId]) => sidesKnownTo(userId, tokens, sides));
  const foes = tokens.filter((t) => (readers.length > 0 ? readers : [sides]).every((known) => opposed(known.get(t.id), known.get(onTurn!.id))));
  const sized = [acting, ...foes];
  const sizeEffects = await sizeEffectsOnAll(campaignId, sized);
  return {
    mover: by.role === 'GM' ? null : shown.get(by.userId ?? '') ?? new Set<string>(),
    players: [...shown.values()],
    dead: deadAmong(tokens, sheets),
    enters: entersSpaces(own ? (await formCreatureOf(own))?.statBlock ?? acting.statBlock : acting.statBlock),
    foes: new Set(foes.map((t) => t.id)),
    sizes: new Map(await Promise.all(sized.map(async (t) => [t.id, await sizeBySheet(campaignId, t.characterId ? sheets.get(t.characterId) : null, t, acting, grid, sizeEffects.get(t.id))] as const))),
  };
}

const footprint = (t: Pick<Token, 'size'>) => ({ width: t.size?.width ?? 1, height: t.size?.height ?? 1 });

/** The feet between two places, straight across open ground. */
export const straightFt = (from: Cell, to: Cell, map: GridFrame & { feetPerSquare: number; diagonalRule: string }): number => Math.round(isHexGrid(map)
  ? hexDistance(from, to, map) * (map.feetPerSquare || 5)
  : pathCostFt(from, straightPath(from, to), { feetPerSquare: map.feetPerSquare || 5, diagonalRule: map.diagonalRule === 'alternating' ? 'alternating' : 'flat', difficult: new Set(), costly: new Map(), size: undefined, slowed: false }));

/** What the GMs are told of a move once it is written: a creature in its way that a player is not sent. */
export interface MoveNotice { tokenId: string; text: string }
/** The squares the acting creature's counted move went over, without the start (TokenMovedEvent `path`). */
export interface WalkedWay { tokenId: string; path: Cell[] }

export const SPACE_TAKEN = 'Another creature stands there: a move cannot end in its space';
/** What a player reads where only something the DM keeps to themselves stops the move (as services/turnEconomy.ts `It cannot act now`). */
export const MOVE_STOPPED = 'It cannot move there now';

/**
 * Check the acting combatant's move against its budget and count it, in one
 * step. `before` and `after` are the map's tokens under its lock, around the
 * write. `refused` says why the move may not be written: nothing of it may
 * then happen, the tokens moved with it included. `reserved` is null where
 * the move costs nothing. `sight` is moveSight's, read before the lock.
 * `told` is what the GMs are to hear once it is written (tellMove).
 * `drag`: the grappled creatures it takes along, moved in `after` already
 * (services/drag.ts); one of them pays nothing on its own turn either.
 * `way`: the squares (hexes) the acting creature went.
 */
export async function reserveMove(tx: Prisma.TransactionClient, campaignId: string, mapId: string, before: readonly Token[], after: readonly Token[], sight: MoveSight | null, drag?: { ids: readonly string[]; halved: boolean }, /** The map's walls, where the caller has read them under the same lock. */ stored?: Prisma.JsonValue): Promise<{ refused: string } | { reserved: ReservedMove | null; told?: MoveNotice; way?: WalkedWay }> {
  const free = { reserved: null };
  const turnOfId = getState(campaignId).active ? getState(campaignId).currentTokenId : null;
  const acts = before.find((t) => t.id === turnOfId);
  const under = ledMount(before, turnOfId);
  const led = under && await ridesByRules(campaignId, tx) ? under : null;
  // One that is not in the fight has no feet to count.
  const token = led && getState(campaignId).combatants.some((c) => c.tokenId === led.id) ? led : acts;
  const tokenId = token?.id ?? null;
  const next = after.find((t) => t.id === tokenId);
  const rides = after.find((t) => t.id === turnOfId);
  if (acts && rides && (acts.mountedOn ?? null) !== (rides.mountedOn ?? null)) return reserveRide(tx, campaignId, mapId, acts, rides, after, false);
  if (!token || !next || token.mountedOn || drag?.ids.includes(token.id)) return free;
  const to = next.position;
  const shifted = token.position.x !== to.x || token.position.y !== to.y;
  const climbedFt = Math.abs((next.elevation ?? 0) - (token.elevation ?? 0));
  if (!shifted && climbedFt === 0) return free;
  const map = await tx.map.findUnique({
    where: { id: mapId },
    select: {
      difficultCells: true, wallSegments: stored === undefined, feetPerSquare: true, diagonalRule: true, width: true, height: true, gridSize: true, gridType: true, gridOffsetX: true, gridOffsetY: true,
      campaign: { select: { gameSystem: true, automation: true, rules: true } },
      areas: { where: { kind: 'area', audience: 'ALL' } },
    },
  });
  if (!map) return free;
  // A surprised creature moves not at all on its first turn (SRD 5.1, Surprise), whether or not the feet are counted.
  const rules = map.campaign.rules && typeof map.campaign.rules === 'object' && !Array.isArray(map.campaign.rules) ? map.campaign.rules as Record<string, unknown> : {};
  const surprised = surpriseRefusal(getState(campaignId).combatants.find((c) => c.tokenId === token.id), rules, 'act');
  if (surprised && getState(campaignId).currentTokenId === turnOfId) return { refused: surprised };
  const walkedFt = straightFt(token.position, to, map);
  const walk = (e: TurnEconomy) => straightWalk(e.straight, { from: token.position, to, feet: walkedFt, level: climbedFt === 0 }, map, e.counted?.length ?? 0);
  if (movementRule(map.campaign.automation) === 'manual') {
    // No feet are counted, but a straight walk is read all the same. The order is sent again as after a counted move: a change of it stops a send still under way.
    let was: StraightWalk | undefined;
    let own = false;
    const kept = changeEconomy(campaignId, token.id, (e) => {
      if (getState(campaignId).currentTokenId !== turnOfId) return null;
      own = true;
      was = e.straight;
      return withWalk(e, walk(e));
    });
    return kept.ok && own ? { reserved: { campaignId, tokenId: token.id, feet: 0, turn: turnOf(getState(campaignId)), kind: 'walk', ...(was && { was }) } } : free;
  }
  const mover = (await readMovers(tx, campaignId, [token], map.campaign.rules)).get(token.id)!;
  const { strides } = mover;
  // No difficult terrain slows it on a turn it dashes, creatures in the way and an area's dearer foot (`costly`) included.
  const acting = getState(campaignId).combatants.find((c) => c.tokenId === token.id);
  const runs = mover.runs && !!acting && !!economyOf(acting).dashed;
  const feetPerSquare = map.feetPerSquare || 5;
  const hex = isHexGrid(map) ? map : undefined;

  // Other creatures' spaces.
  const stood = new Map(before.map((t) => [t.id, t.position]));
  // None that is moved with it.
  const others = sight ? standsInTheWay(next, after.filter((t) => stood.get(t.id)?.x === t.position.x && stood.get(t.id)?.y === t.position.y), (t) => sight.dead.has(t.id), feetPerSquare) : [];
  const meets = (at: { x: number; y: number }, t: Token) => (hex ? hexDistance(at, t.position, map) === 0 : overlaps(at, footprint(token), t.position, footprint(t)));
  const shownTo = (player: Shown, t: Token) => t.visible !== false && player.has(t.id);
  // One it stood in already is left as it is while the token only rises or sinks.
  const inTheEnd = sight && !sight.enters
    ? others.filter((t) => !sharesSpace(t.statBlock) && !ownTiny(token, t, feetPerSquare) && meets(to, t) && (shifted || !sameHeight(token, t, feetPerSquare)))
    : [];
  if (inTheEnd.some((t) => !sight!.mover || shownTo(sight!.mover, t)) && getState(campaignId).currentTokenId === turnOfId) return { refused: SPACE_TAKEN };
  // The feet moved are read by every player who is sent the mover: a creature one of them does not see would show in them.
  const readers = sight ? [...sight.players.filter((p) => p.has(token.id)), ...(sight.mover ? [sight.mover] : [])] : [];
  const counts = (t: Token) => readers.every((p) => shownTo(p, t));
  const frame = frameOf(map, map.campaign.gameSystem, map.campaign.rules);
  const areas = map.areas.filter((a) => (!strides || areaIsMagical(a)) && !isFreeArea(mover.free, { label: a.label, magical: areaIsMagical(a) }));
  const terrain = new Set(runs ? [] : [...(strides ? [] : difficultCellSet(map.difficultCells)), ...areaDifficultCells(areas, frame)]);
  // A won overrun opens that creature's space for this turn.
  const passes = new Set(getState(campaignId).combatants.find((c) => c.tokenId === token.id)?.economy?.passes);
  const spaces = creatureSpaces(token, others.filter(counts), { isFoe: (t) => sight!.foes.has(t.id) && !passes.has(t.id), sizeOf: (t) => sight!.sizes.get(t.id) ?? null, nimble: mover.nimble, enters: sight?.enters === true, feetPerSquare, hex: !!hex });
  const difficult = strides || runs || mover.free?.creatures ? terrain : new Set([...terrain, ...spaces.slow]);
  const costly = areaMovementCosts(runs ? [] : areas, frame);
  // What stands in the way of a step (5E): the drawn walls and shut doors, and the walls spells raise that nothing passes, those every player is sent.
  const walls = (map.campaign.gameSystem ?? 'FIFTH_EDITION') !== 'FIFTH_EDITION' ? undefined : wallSteps([
    ...storedWalls(stored ?? map.wallSegments).filter((w) => w.type !== 'door-open'),
    ...areaWalls(map.areas.filter((a) => !a.hiddenFromPlayers), frame).filter((w) => w.blocksMovement),
  ], map);
  // SRD 5.1, Grappling: the speed is halved while it drags, so whatever a foot costs costs double.
  const times = drag?.halved ? 2 : 1;
  // Who flies, or moves through walls, passes no corner of them.
  const incorporeal = traitNamed(token.statBlock, 'incorporeal movement') !== null;
  const airborne = (next.elevation ?? 0) > 0 && (mover.told.speeds.fly ?? 0) > 0;
  const wallsFor = (kind: MoveMode) => (incorporeal || airborne || kind === 'fly' ? undefined : walls);
  const rulesOf = (slowed: boolean, kind: MoveMode): MoveRules =>
    ({ feetPerSquare, diagonalRule: map.diagonalRule === 'alternating' ? 'alternating' : 'flat', difficult, costly, size: token.size, slowed, blocked: spaces.blocked, walls: wallsFor(kind), ...(hex && { hex }) });
  /** The way within `left` feet, its end where the token really stops, and what the move costs; null where creatures close it. */
  const travel = (slowed: boolean, left: number, kind: MoveMode): { feet: number; way?: Cell[] } | null => {
    const up = climbedFt * (slowed ? 2 : 1);
    const found = cheapestWay(token.position, to, rulesOf(slowed, kind), map, left / times - up);
    return found && { feet: Math.round(found.costFt + up) * times, way: found.path.map((cell, i) => (i === found.path.length - 1 ? { x: to.x, y: to.y } : cell)) };
  };
  let feet = 0;
  let turn = '';
  let kind: MoveMode = 'walk';
  let was: StraightWalk | undefined;
  let hiddenCost = false;
  let way: Cell[] | undefined;
  // From here on nothing waits: the turn, the feet left and the feet added are one step.
  const counted = changeEconomy(campaignId, token.id, (e) => {
    const state = getState(campaignId);
    // The turn passed while this read: the move is no longer its own.
    if (state.currentTokenId !== turnOfId) return null;
    const usedOf = ({ speeds, conditions }: Pick<Mover, 'speeds' | 'conditions'>) => {
      const kinds = moveKinds(speeds, e.moving, conditions).map((real) => {
        // Every player reads the feet: they cost only what the open conditions and speeds explain.
        const k = { ...real, slowed: moveIsSlowed(real.kind, mover.told.speeds, mover.told.conditions), hiddenCost: real.slowed };
        const left = k.speed === null ? Infinity : Math.max(0, movementBudgetFt(k.speed, e) - e.movementFt);
        const by = travel(k.slowed, left, k.kind);
        return { ...k, feet: by?.feet ?? null, way: by?.way, left, reaches: !!by && by.feet <= left };
      });
      // The first that reaches; where none does, the one that comes nearest is the one refused.
      const short = (k: (typeof kinds)[number]) => (k.feet === null ? Infinity : k.feet - k.left);
      return kinds.find((k) => k.reaches) ?? kinds.reduce((best, k) => (short(k) < short(best) ? k : best));
    };
    const used = usedOf(mover);
    hiddenCost = used.hiddenCost && !used.slowed;
    if (used.feet !== null && used.feet <= 0) return null;
    turn = turnOf(state);
    if (!used.reaches || used.feet === null) {
      // A player reads the feet they know of; where only something the DM hides stops the move, no more than that.
      const said = sight?.mover ? usedOf(mover.told) : used;
      if (said.reaches) return MOVE_STOPPED;
      const dragging = times > 1 ? '. Dragging a creature costs double' : '';
      if (said.feet === null) return `No way leads there${said.left === Infinity ? '' : ` with the ${said.left} ft left this turn`}: creatures stand in the way${dragging}`;
      const went = said.way ?? straightPath(token.position, to, hex);
      const plain = Math.round(pathCostFt(token.position, straightPath(token.position, to, hex), { ...rulesOf(said.slowed, said.kind), difficult: new Set(), costly: undefined }) + climbedFt * (said.slowed ? 2 : 1)) * times;
      const around = said.feet > plain ? '. Difficult terrain is in the way: this is the cheapest way through it or round it' : '';
      const stone = wallsFor(said.kind);
      const corner = stone && went.some((cell, i) => stone.cuts(i ? went[i - 1] : token.position, cell, token.size))
        ? '. A diagonal past a wall corner counts two squares' : '';
      return `That is ${said.feet} ft, ${said.left} ft left this turn${dragging}${around}${corner}`;
    }
    ({ feet, kind, way } = used);
    was = e.straight;
    return withWalk({ ...e, movementFt: Math.min(10000, e.movementFt + used.feet) }, walk(e));
  });
  if (!counted.ok) return getState(campaignId).combatants.some((c) => c.tokenId === token.id) ? { refused: counted.error } : free;
  const names = (list: Token[]) => list.map((t) => tokenDisplayName(t)).join(', ');
  const went = way ?? straightPath(token.position, to, hex);
  const uncounted = others.filter((t) => !counts(t) && !inTheEnd.includes(t) && went.some((cell) => meets(cell, t)));
  const text = [
    ...(inTheEnd.length ? [`ends in the space of ${names(inTheEnd)}, which its player does not see: the move was not refused`] : []),
    ...(uncounted.length ? [`crosses the space of ${names(uncounted)}, which not every player sees: it did not count`] : []),
  ].map((line) => `${tokenDisplayName(token)} ${line}.`).join(' ');
  const told = [text, ...(hiddenCost && turn ? [`${tokenDisplayName(token)} moves at double cost by something only you see: no extra feet were counted.`] : [])].filter(Boolean).join(' ');
  return {
    reserved: turn ? { campaignId, tokenId: token.id, feet, turn, kind, ...(was && { was }) } : null,
    ...(told && { told: { tokenId: token.id, text: told } }),
    ...(way?.length && { way: { tokenId: token.id, path: way } }),
  };
}

/**
 * Getting on or off a mount on the rider's own turn: half its walking speed, once a turn, and a mount within 5 feet (SRD 5.1,
 * Mounting and Dismounting). `rider` and `next` are the token around the write. The GM is never refused: what is left is what it costs then.
 */
export async function reserveRide(tx: Prisma.TransactionClient, campaignId: string, mapId: string, rider: Token, next: Token, after: readonly Token[], gm: boolean): Promise<{ refused: string } | { reserved: ReservedMove | null }> {
  const free = { reserved: null };
  if (!getState(campaignId).active || getState(campaignId).currentTokenId !== rider.id) return free;
  const map = await tx.map.findUnique({ where: { id: mapId }, select: { ...GRID_FRAME_SELECT, feetPerSquare: true, diagonalRule: true, campaign: { select: { gameSystem: true, automation: true, rules: true } } } });
  if (!map || (map.campaign.gameSystem ?? 'FIFTH_EDITION') !== 'FIFTH_EDITION' || movementRule(map.campaign.automation) === 'manual') return free;
  const rules = map.campaign.rules && typeof map.campaign.rules === 'object' && !Array.isArray(map.campaign.rules) ? map.campaign.rules as Record<string, unknown> : {};
  const surprised = surpriseRefusal(getState(campaignId).combatants.find((c) => c.tokenId === rider.id), rules, 'act');
  if (surprised && !gm) return { refused: surprised };
  const mounted = next.mountedOn ? after.find((t) => t.id === next.mountedOn) : undefined;
  if (!gm && mounted && !withinReach(rider, mounted, 5, { ...map, gridType: map.gridType as GridType, diagonalRule: map.diagonalRule === 'alternating' ? 'alternating' : 'flat' })) return { refused: MOUNT_TOO_FAR };
  const left = !mounted && rider.mountedOn ? after.find((t) => t.id === rider.mountedOn) : undefined;
  if (!gm && left && !withinReach(next, left, 5, { ...map, gridType: map.gridType as GridType, diagonalRule: map.diagonalRule === 'alternating' ? 'alternating' : 'flat' })) return { refused: 'It gets off within 5 feet of its mount' };
  const mover = (await readMovers(tx, campaignId, [rider], map.campaign.rules)).get(rider.id)!;
  const costBy = ({ speeds }: Pick<Mover, 'speeds'>, e: TurnEconomy): number | string => {
    const best = turnSpeed(speeds, undefined);
    const speed = standUpSpeedFt(speeds.walk, best);
    if (speed === null || best === null) return 0;
    const cost = Math.floor(speed / 2);
    const left = Math.max(0, movementBudgetFt(best, e) - e.movementFt);
    if (gm) return Math.min(cost, left);
    if (speed === 0) return 'Speed 0: it can neither get on nor off a mount';
    return left < cost ? `Getting on or off a mount takes ${cost} ft of movement: ${left} ft left this turn` : cost;
  };
  let feet = 0;
  let turn = '';
  const counted = changeEconomy(campaignId, rider.id, (e) => {
    const state = getState(campaignId);
    if (state.currentTokenId !== rider.id) return null;
    if (e.rode && !gm) return 'It got on or off a mount this turn already';
    const cost = costBy(mover, e);
    if (typeof cost === 'string') {
      const said = costBy(mover.told, e);
      return typeof said === 'string' ? said : MOVE_STOPPED;
    }
    feet = cost;
    turn = turnOf(state);
    return withWalk({ ...e, movementFt: Math.min(10000, e.movementFt + cost), rode: { feet: cost, from: rider.mountedOn ?? null, at: { ...rider.position }, to: { ...next.position } } }, undefined);
  });
  if (!counted.ok) return getState(campaignId).combatants.some((c) => c.tokenId === rider.id) ? { refused: counted.error } : free;
  return { reserved: turn ? { campaignId, tokenId: rider.id, feet, turn, kind: 'walk', rode: true } : null };
}
export const MOUNT_TOO_FAR = 'A mount must stand within 5 feet';

/** Tell the GMs what a move that is written now met and its player is not to know (reserveMove's `told`). */
export async function tellMove(campaignId: string, told: MoveNotice | undefined): Promise<void> {
  if (told) await tellGms(campaignId, 'Movement', told.text, told.tokenId);
}

/** Give back the feet of a move whose write failed, unless its turn is over (the next one starts at nothing). */
export function releaseMove(move: ReservedMove | null): void {
  if (!move || turnOf(getState(move.campaignId)) !== move.turn) return;
  changeEconomy(move.campaignId, move.tokenId, ({ rode, ...e }) => withWalk({ ...e, ...(rode && !move.rode && { rode }), movementFt: Math.max(0, e.movementFt - move.feet) }, move.was));
}

type Budgets = Map<string, Pick<TurnEconomy, 'budgetFt' | 'walkFt' | 'strides' | 'free' | 'rises' | 'nimble'>>;

/** Each of these combatants' budget this turn and its walking speed by token id, null for an unknown speed: `gm` the true ones, `told` without what only the DM knows (Mover). Undefined while the campaign's movement rule is off. A flyer that cannot stay up, and a rider or a mount knocked prone, is noticed here (services/falls.ts, services/unseating.ts). */
export async function budgetsOf(campaignId: string, state: CombatState, tokens: readonly Token[], settings: { automation?: unknown; rules?: unknown } | null): Promise<{ gm: Budgets; told: Budgets } | undefined> {
  if (!state.active || movementRule(settings?.automation) === 'manual') {
    forgetFlyers(campaignId);
    noticeRiders(campaignId, state, tokens);
    return undefined;
  }
  const entries = new Map(state.combatants.map((c) => [c.tokenId, c]));
  const fighting = tokens.filter((t) => entries.has(t.id));
  const movers = await readMovers(prisma, campaignId, fighting, settings?.rules);
  noticeFalls(campaignId, fighting, movers);
  noticeRiders(campaignId, state, tokens);
  const budgets = (of: (mover: Mover) => Pick<Mover, 'speeds' | 'strides' | 'free' | 'runs' | 'rises' | 'nimble'>): Budgets => new Map([...movers].map(([id, mover]) => {
    const { speeds: s, strides, free, runs, rises, nimble } = of(mover);
    const economy = economyOf(entries.get(id)!);
    const speed = turnSpeed(s, economy.moving);
    return [id, { budgetFt: speed === null ? null : movementBudgetFt(speed, economy), walkFt: s.walk, ...(runs && economy.dashed ? { strides: 'all' as const } : strides && { strides: true as const }), ...(free && { free }), ...(rises && { rises: true as const }), ...(nimble && { nimble: true as const }) }];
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
