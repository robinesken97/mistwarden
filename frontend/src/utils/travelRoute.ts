// Added for Mistwarden on 2027-01-01.
/**
 * A route on a travel map: a map whose square or hex is miles wide. Pure: the cells the party passes, what they cost, where
 * each day ends. The day itself (rations, saves, weather) is the server's (travelDay); this only says how long the way is.
 */
import { MAP_LIMITS } from '@/constants/mapLimits';
import { cellAt, cellCentre, cellOnMap, type GridFrame } from '@/utils/tokenCentre';
import { FEET_PER_MILE, fiveMinutes, routeSteps as steps, sightCells, type RoutePoint } from '@/utils/travelSteps';
import type { TravelPace } from '@/types/travel';
import type { GameDate } from '@/utils/calendar';

// What the server counts with too, the same file there.
export { FEET_PER_MILE, fiveMinutes, hoursOpen, MARCH_HOURS, openedAlong, routeSteps, type RoutePoint } from '@/utils/travelSteps';
/** As the travel day's pace (backend utils/travelDay.ts). */
export const MILES_PER_HOUR: Record<TravelPace, number> = { fast: 4, normal: 3, slow: 2 };

/** A square wider than any battle map's is a travel map's: no second setting that could say otherwise. */
export const isTravelMap = (map: { feetPerSquare?: number } | null | undefined): boolean => (map?.feetPerSquare ?? 0) > MAP_LIMITS.maxBattleFeetPerSquare;

/** Along the map's edge the other of the two hexes between: every second one lies half outside. */
const inside = ({ x, y }: RoutePoint, frame: GridFrame): RoutePoint =>
  [{ x, y }, { x: x - 1, y }, { x: x + 1, y }, { x, y: y - 1 }, { x, y: y + 1 }].find((cell) => cellOnMap(cell, frame)) ?? { x, y };

/** Every cell of the way, the first point included: the straight line of cells between two bends. */
export function routeCells(points: readonly RoutePoint[], frame: GridFrame): RoutePoint[] {
  const cells: RoutePoint[] = points.slice(0, 1).map(({ x, y }) => ({ x, y }));
  for (let i = 1; i < points.length; i++) {
    const [from, to] = [points[i - 1]!, points[i]!];
    const n = steps(from, to, frame);
    const [a, b] = [cellCentre(from, frame), cellCentre(to, frame)];
    for (let s = 1; s <= n; s++) {
      // A hair off the line: one that runs along the edge between two hexes always falls to the same side.
      const at = s === n ? to : inside(cellAt({ x: a.x + ((b.x - a.x) * s) / n + 1e-3, y: a.y + ((b.y - a.y) * s) / n + 1e-3 }, frame), frame);
      cells.push({ x: at.x, y: at.y, ...(to.hard && { hard: true }) });
    }
  }
  return cells;
}

/**
 * `cell` put at the route's end; a route drawn back over itself is cut there, so a slip of the hand is taken back by going
 * back. A finger that brushed the corner of a cell on its way to the one beside it did not go through it.
 */
export function addToRoute(points: readonly RoutePoint[], cell: RoutePoint, frame: GridFrame): RoutePoint[] {
  const back = points.findIndex((p) => p.x === cell.x && p.y === cell.y);
  if (back >= 0) return points.slice(0, back + 1);
  const [before, last] = points.slice(-2);
  const brushed = !!before && !!last && steps(before, cell, frame) === 1 && steps(last, cell, frame) === 1;
  return [...(brushed ? points.slice(0, -1) : points), cell];
}

/** The route without its last stretch of one ground: what Undo takes back of a way that was there before the card was opened. */
export function cutLastStretch(points: readonly RoutePoint[]): RoutePoint[] {
  let end = points.length - 1;
  const hard = !!points[end]?.hard;
  while (end > 0 && !!points[end]!.hard === hard) end--;
  return points.slice(0, end + 1);
}

/** How far the party's marker stands from the middle of a place it has reached, in its own widths. */
const PARTY_ASIDE = 0.7;

/** Where the party's marker stands beside a place: on the trail that led there, or at the start of the route, whose line begins at `from` with the marker. */
export interface PartyAside { at: { x: number; y: number }; on: 'trail' | 'route' | null; from: number }

/** Null where the marker stands on no place: then it keeps to its own cell. */
export function partyAside(tokens: ReadonlyArray<{ party?: boolean; position: { x: number; y: number }; size: { width: number } }>, trail: readonly { x: number; y: number }[], route: readonly { x: number; y: number }[], frame: GridFrame): PartyAside | null {
  const party = tokens.find((t) => t.party);
  const here = (c: { x: number; y: number } | undefined) => !!c && !!party && c.x === party.position.x && c.y === party.position.y;
  if (!party || !tokens.some((t) => !t.party && here(t.position))) return null;
  const place = cellCentre(party.position, frame), far = PARTY_ASIDE * party.size.width * frame.gridSize;
  for (const [on, way] of [['trail', here(trail[trail.length - 1]) ? [...trail].reverse() : []], ['route', here(route[0]) ? route : []]] as const) {
    const points = way.map((c) => cellCentre(c, frame));
    const from = points.findIndex((p) => Math.hypot(p.x - place.x, p.y - place.y) >= far);
    if (from < 1) continue;
    const [a, b] = [points[from - 1]!, points[from]!].map((p) => Math.hypot(p.x - place.x, p.y - place.y)) as [number, number];
    const part = (far - a) / (b - a);
    return { at: { x: points[from - 1]!.x + (points[from]!.x - points[from - 1]!.x) * part, y: points[from - 1]!.y + (points[from]!.y - points[from - 1]!.y) * part }, on, from };
  }
  return { at: { x: place.x + far * Math.SQRT1_2, y: place.y - far * Math.SQRT1_2 }, on: null, from: 0 };
}

/** The way as points close together, a cell's middle and halfway to the next: what a name must not lie on. A leg moved by hand is no way. */
export function wayPoints(way: readonly { x: number; y: number }[], frame: GridFrame): Array<{ x: number; y: number }> {
  const points = way.map((cell) => cellCentre(cell, frame));
  return points.flatMap((p, i) => {
    const q = points[i + 1];
    return q && Math.hypot(q.x - p.x, q.y - p.y) < 2 * frame.gridSize ? [p, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }] : [p];
  });
}

/** Where the way runs as seen from a place on it, one long: its name stands on the other side. Null where none comes near. */
export function waySide(place: { x: number; y: number }, way: readonly { x: number; y: number }[], frame: GridFrame): { x: number; y: number } | null {
  const at = cellCentre(place, frame);
  let [x, y] = [0, 0];
  for (const cell of way) {
    const p = cellCentre(cell, frame);
    const far = Math.hypot(p.x - at.x, p.y - at.y);
    if (far === 0 || far > 4 * frame.gridSize) continue;
    x += (p.x - at.x) / far;
    y += (p.y - at.y) / far;
  }
  const long = Math.hypot(x, y);
  return long < 1e-6 ? null : { x: x / long, y: y / long };
}

/**
 * The places still hidden whose ground the way comes so near that the fog opens less there (openedAlong): the players will see a gap. In the
 * order they come; the one at the way's own end is where they are going, not what they pass.
 */
export function hiddenOnWay<T extends { visible?: boolean; party?: boolean; type: string; position: { x: number; y: number }; hiddenGround?: number | null }>(way: readonly { x: number; y: number }[], tokens: readonly T[], feetPerSquare: number, frame: GridFrame): T[] {
  const end = way[way.length - 1];
  if (way.length < 2) return [];
  return tokens.filter((t) => t.type === 'object' && t.visible === false && !t.party && (t.position.x !== end!.x || t.position.y !== end!.y)).flatMap((place) => {
    const at = cellCentre(place.position, frame);
    const far = way.map((cell) => { const p = cellCentre(cell, frame); return Math.hypot(p.x - at.x, p.y - at.y) / frame.gridSize; });
    const nearest = Math.min(...far);
    return nearest - (place.hiddenGround ?? 1) - 0.5 < sightCells(feetPerSquare) ? [{ place, comes: far.indexOf(nearest) }] : [];
  }).sort((a, b) => a.comes - b.comes).map(({ place }) => place);
}

export interface RoutePlan {
  miles: number;
  /** Of them in difficult terrain, where a mile counts as two. */
  hardMiles: number;
  hours: number;
  /** The index in the cells where each day ends, the last of them the route's end. */
  days: number[];
  /** Hours walked on the last day. */
  lastHours: number;
}

/** What the way costs. `hoursToday` is what is left of today's march, `hoursADay` the days after it. */
export function planRoute(cells: readonly RoutePoint[], by: { milesPerCell: number; milesPerHour: number; hoursToday: number; hoursADay: number }): RoutePlan {
  const costOf = (c: RoutePoint) => (by.milesPerCell * (c.hard ? 2 : 1)) / by.milesPerHour;
  const plan: RoutePlan = { miles: 0, hardMiles: 0, hours: 0, days: [], lastHours: 0 };
  let left = by.hoursToday;
  cells.slice(1).forEach((cell, i) => {
    const cost = costOf(cell);
    if (plan.lastHours + cost > left + 1e-9) {
      plan.days.push(i);
      plan.lastHours = 0;
      // A day too short for one cell would never end: it walks that cell.
      left = Math.max(by.hoursADay, cost);
    }
    plan.miles += by.milesPerCell;
    if (cell.hard) plan.hardMiles += by.milesPerCell;
    plan.hours += cost;
    plan.lastHours += cost;
  });
  if (cells.length > 1) plan.days.push(cells.length - 1);
  return plan;
}

const two = (miles: number) => Math.round(miles * 100) / 100;
/** "10.25 miles", "1 mile". */
export const milesWords = (miles: number): string => `${two(miles)} ${two(miles) === 1 ? 'mile' : 'miles'}`;

/** What steps cost: "5/10/5/10 ft", on a travel map "0.25/0.5/0.25/0.5 mile". */
export const stepsWords = (feet: readonly number[], feetPerSquare: number): string =>
  isTravelMap({ feetPerSquare }) ? `${feet.map((step) => two(step / FEET_PER_MILE)).join('/')} mile` : `${feet.join('/')} ft`;

/** To the next five minutes: "4 h 40 min", "35 min", "6 h". */
export function hoursWords(hours: number): string {
  const minutes = fiveMinutes(hours);
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  return [h > 0 && `${h} h`, (m > 0 || h === 0) && `${m} min`].filter(Boolean).join(' ');
}

/** What a day has come to on the clock: the hours on foot, and the rest since they set out (a fight, a short rest). */
export const stoppedHours = (began: GameDate, now: GameDate, walked: number): number =>
  Math.max(0, ((now.day - began.day) * 1440 + now.minute - began.minute - fiveMinutes(walked)) / 60);
