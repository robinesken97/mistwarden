// Added for Mistwarden on 2027-01-01.
/**
 * The journey on a travel map (Map.travel), as pure functions: what of it each reader is sent, whether a route can be walked,
 * how far a day goes along it, when the day is over, and which fog the trail opens. The walk itself: services/travelMap.ts.
 *
 * A player is sent the trail and where they slept on it, nothing else. Every other field is the DM's: where they are going, what has come to them, how
 * far they have marched, and the scene the last fight was played in each tell of what is still to come.
 */

import { MAP_LIMITS } from '../validators/mapLimits';
import { MINUTES_PER_DAY, advanceDate, type GameDate } from './calendar';
import { cellCentre, cellOnMap, isHexGrid, squareOrigin, type GridFrame } from './tokenCentre';
import { fogHexes } from './tokenFog';
import { FEET_PER_MILE, MARCH_HOURS, openedAlong, routeSteps, sightCells, type RoutePoint } from './travelSteps';

type Cell = { x: number; y: number };

/** What the campaign's encounter table gave. */
export interface TravelEncounter {
  name: string; table: string; roll: number; icon?: string;
  creatures?: Array<{ name: string; count: number }>;
  /** The table has been to the fight's scene and is back. */
  fought?: boolean;
}
/** What ended a day's march: the hours the DM chose, the day's eight, or a forced march's own past them. */
export const MARCH_ENDS = ['chosen', 'day', 'forced'] as const;
export type MarchEnd = (typeof MARCH_ENDS)[number];
/** `at`: the calendar as they stopped. `why`: what ended the march, beside `night`. */
export interface TravelStop { encounter?: TravelEncounter; placeTokenId?: string; night?: boolean; why?: MarchEnd; at?: GameDate }
/** What is walked of the calendar day they are on. `fed`: the characters who have had its food and water, the server's own note. */
export interface TravelToday { hours: number; miles: number; began?: GameDate; fed?: string[] }

/** Where the party slept on its way. `day`: the calendar day the night began on, where one is kept. */
export interface TravelNight extends Cell { day?: number }

/** `Map.travel` as stored. */
export interface MapTravel {
  trail: Cell[];
  nights?: TravelNight[];
  route?: RoutePoint[];
  stop?: TravelStop | null;
  today?: TravelToday;
  canTakeBack?: boolean;
  lastSceneId?: string;
  /** The feet a square was before the map had miles: what the sizes of its tokens are still counted in. The server's own note. */
  battleFeet?: number;
  /** The scenes the party was put into at this stop, so a second press sets up nothing twice. The server's own note. */
  setups?: Array<{ sceneId: string; templateId?: string; creatures: boolean }>;
}
/** `Map.travelFrom` as stored. */
export interface TravelFrom { mapId: string; name: string }

/** The most cells of a route in one request, and of the trail that is kept: the oldest go first. */
export const ROUTE_CELLS_MAX = 5000;
/** An encounter is rolled for each of these begun. */
export const ENCOUNTER_HOURS = 4;
const EPS = 1e-9;

/** A square wider than any battle map's is a travel map's. */
export const isTravelMap = (map: { feetPerSquare: number }): boolean => map.feetPerSquare > MAP_LIMITS.maxBattleFeetPerSquare;
export const milesPerCell = (map: { feetPerSquare: number }): number => map.feetPerSquare / FEET_PER_MILE;

export const sameCell = (a: Cell | null | undefined, b: Cell | null | undefined): boolean => !!a && !!b && a.x === b.x && a.y === b.y;

export function readTravel(stored: unknown): MapTravel | null {
  return stored && typeof stored === 'object' && Array.isArray((stored as MapTravel).trail) ? (stored as MapTravel) : null;
}
export function readTravelFrom(stored: unknown): TravelFrom | null {
  const from = stored as Partial<TravelFrom> | null;
  return from && typeof from === 'object' && typeof from.mapId === 'string' ? { mapId: from.mapId, name: String(from.name ?? '') } : null;
}

/** What the DM is sent of the journey, built field by field: a field added later reaches nobody until it is named here. */
export type TravelSent = Pick<MapTravel, 'trail'> & Partial<Omit<MapTravel, 'setups' | 'battleFeet'>>;

/**
 * `Map.travel` as one reader is sent it: for anyone but the DM the trail and its nights alone. A party the DM has put somewhere else by hand has left
 * its route, its stop and the walk that could be taken back behind.
 */
export function travelSentTo(role: string | undefined, stored: unknown, tokens: ReadonlyArray<{ party?: boolean; position: Cell }>): TravelSent | null {
  const travel = readTravel(stored);
  if (!travel) return null;
  const trail = travel.trail.map(({ x, y }) => ({ x, y }));
  const nights = travel.nights?.map(({ x, y, day }) => ({ x, y, ...(day !== undefined && { day }) }));
  const walked = { trail, ...(nights?.length && { nights }) };
  if (role !== 'GM') return walked;
  const at = tokens.find((t) => t.party)?.position;
  const { route, stop, today, lastSceneId, canTakeBack } = travel;
  const there = trail.length === 0 || sameCell(at, trail[trail.length - 1]);
  return {
    ...walked,
    ...(route && sameCell(at, route[0]) && { route }),
    stop: there ? stop ?? null : null,
    ...(today && { today: { hours: today.hours, miles: today.miles, ...(today.began && { began: today.began }) } }),
    canTakeBack: there && canTakeBack === true,
    ...(lastSceneId && { lastSceneId }),
  };
}

// ── The route ──

/** Why this route cannot be walked from where the party stands, or null. */
export function routeProblem(route: readonly RoutePoint[], party: Cell, frame: GridFrame): string | null {
  if (!sameCell(route[0], party)) return 'The route must begin where the party stands';
  if (!route.every((cell) => cellOnMap(cell, frame))) return 'The route leaves the map';
  for (let i = 1; i < route.length; i++) if (routeSteps(route[i - 1]!, route[i]!, frame) !== 1) return 'The route has a gap: each cell must lie beside the one before it';
  return null;
}

/** The hours into the walk at which each cell of the route is reached, the first at 0. `hard`: how often an hour of difficult ground counts. */
export function hoursAt(route: readonly RoutePoint[], perCell: number, milesPerHour: number, hard: number): number[] {
  const at = [0];
  for (let i = 1; i < route.length; i++) at.push(at[i - 1]! + (perCell * (route[i]!.hard ? hard : 1)) / milesPerHour);
  // Without the hair a long sum is off by.
  return at.map((hour) => Math.round(hour * 1e6) / 1e6);
}

/** The last cell reached within `hours`. */
export const reached = (at: readonly number[], hours: number): number => {
  let end = 0;
  while (end + 1 < at.length && at[end + 1]! <= hours + EPS) end++;
  return end;
};

/** What ends a march that may come to `hours` in the day. A ship's has no eight hours: it sails those named. */
export const marchEnd = (hours: number, by?: string): MarchEnd =>
  (by === 'ship' || hours < MARCH_HOURS - EPS ? 'chosen' : hours > MARCH_HOURS + EPS ? 'forced' : 'day');

/**
 * The cells an encounter of each four hours begun may come at, one list for each, in order. Counted over the day, not the walk: going on after one does
 * not roll for the same four hours again. The route's own end is left out where another cell is to be had, so a place is arrived at.
 */
export function encounterCells(at: readonly number[], end: number, walked: number): number[][] {
  const blocks: number[][] = [];
  for (let block = Math.ceil(walked / ENCOUNTER_HOURS - EPS); block * ENCOUNTER_HOURS < walked + at[end]! - EPS; block++) {
    const from = block * ENCOUNTER_HOURS - walked, to = from + ENCOUNTER_HOURS;
    const cells: number[] = [];
    for (let i = 1; i <= end; i++) if (at[i - 1]! >= from - EPS && at[i - 1]! < to - EPS) cells.push(i);
    // A cell that takes longer than four hours to cross: on the way through it.
    if (cells.length === 0) cells.push(at.findIndex((hour) => hour > from + EPS));
    blocks.push(cells.length > 1 ? cells.filter((i) => i < at.length - 1) : cells);
  }
  return blocks;
}

const NOTHING = /^(?:nothing|none|no|quiet)\b/i;
/** Whether a row of the encounter table lets them walk on: it gives no creature, and is blank or begins as "No encounter" or "Nothing" does. */
export const walksOn = (text: string, creatures: readonly unknown[] | undefined): boolean => !creatures?.length && (!/[\p{L}\p{N}]/u.test(text) || NOTHING.test(text.trim()));

// ── The day ──

const MORNING = 8 * 60;
/** When they set out after a long rest: at eight the next morning, or as soon after it as the rest is over. */
export function morningAfter(now: GameDate, restMinutes: number): { date: GameDate; minutes: number } {
  // Past midnight the next morning is this day's.
  const toEight = (now.minute < MORNING ? MORNING : MINUTES_PER_DAY + MORNING) - now.minute;
  const minutes = Math.max(restMinutes, toEight);
  return { date: advanceDate(now, minutes), minutes };
}

/** The nights of a journey as they sleep at `at`, one to a cell, and only where the trail still goes. `evening`: as they stopped; after midnight the night is the day before's. */
export function nightsWith(nights: readonly TravelNight[] = [], at: Cell | null, evening: GameDate | null, trail: readonly Cell[]): TravelNight[] {
  const day = evening && (evening.minute < MORNING ? Math.max(0, evening.day - 1) : evening.day);
  const all = at ? [...nights.filter((n) => !sameCell(n, at)), { x: at.x, y: at.y, ...(day !== null && { day }) }] : nights;
  const on = new Set(trail.map(({ x, y }) => `${x},${y}`));
  return all.filter(({ x, y }) => on.has(`${x},${y}`));
}

/** What is walked today: nothing yet after a rest and on a new calendar day. Where no calendar is kept only the rest ends a day. */
export function todayOn(today: TravelToday | undefined, now: GameDate | null, rested: boolean): TravelToday & { fed: string[] } {
  const goesOn = today && !rested && (!now || !today.began || today.began.day === now.day);
  return goesOn ? { ...today, fed: today.fed ?? [] } : { hours: 0, miles: 0, ...(now && { began: now }), fed: [] };
}

// ── The fog ──

interface PlaceToken { type?: string; visible: boolean; position: Cell; hiddenGround?: number; party?: boolean }
/** The places whose ground stays under the fog. */
export const hiddenPlaces = (tokens: readonly PlaceToken[]): Array<Cell & { ground: number }> =>
  tokens.filter((t) => t.type === 'object' && t.visible === false && !t.party).map((t) => ({ x: t.position.x, y: t.position.y, ground: t.hiddenGround ?? 1 }));

/** The fog squares a way opens from its cell `first` up to `end`, by their index in the map's fog (utils/tokenFog.ts). The cells before and after them only shape the edge. */
export function openedCells(way: readonly Cell[], hidden: ReadonlyArray<Cell & { ground: number }>, map: GridFrame & { feetPerSquare: number }, first = 0, end = way.length): Set<number> {
  const sight = sightCells(map.feetPerSquare), from = squareOrigin(map), g = map.gridSize;
  const inside = (at: Cell) => at.x > 0 && at.y > 0 && at.x < map.width * g && at.y < map.height * g;
  const hexes = isHexGrid(map) ? fogHexes(map).map((of) => of.filter(inside)) : [];
  // A fog square of a hex map is drawn as its hexes: all of them must be in reach.
  const middles = (row: number, col: number) => { const of = hexes[row * map.width + col]; return of?.length ? of : [{ x: from.x + (col + 0.5) * g, y: from.y + (row + 0.5) * g }]; };
  const open = new Set<number>();
  for (const [i, cells] of openedAlong(way, hidden, sight, map).entries()) {
    if (i < first || i >= end) continue;
    const far = cells * g;
    // In the midst of a hidden place's ground nothing opens, the square they stand in neither: the party's token is seen over the fog.
    if (far <= 0) continue;
    const c = cellCentre(way[i]!, map);
    const [x, y] = [c.x - from.x, c.y - from.y];
    for (let row = Math.max(0, Math.floor((y - far) / g)); row < map.height && row * g <= y + far; row++) {
      for (let col = Math.max(0, Math.floor((x - far) / g)); col < map.width && col * g <= x + far; col++) {
        if (middles(row, col).every((m) => Math.hypot(m.x - c.x, m.y - c.y) <= far)) open.add(row * map.width + col);
      }
    }
  }
  return open;
}
