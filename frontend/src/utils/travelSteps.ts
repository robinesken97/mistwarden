// Added for Mistwarden on 2027-01-01.
/**
 * What the server and the page both count of a way on a travel map (a map whose square or hex is miles wide): a step, the
 * clock's five minutes, and how far the fog opens round the trail. Pure, and the same file, byte for byte, in
 * backend/src/utils and frontend/src/utils.
 */
import { calcGridDistance, cellCentre, hexDistance, isHexGrid, type GridFrame } from './tokenCentre';

export const FEET_PER_MILE = 5280;
/** How far the party sees from the trail, in miles. */
export const SEEN_MILES = 1.5;

/** One place on the route. `hard`: the way from the place before it is difficult terrain. */
export interface RoutePoint { x: number; y: number; hard?: boolean }

/** How many cells lie between two places, a diagonal one as a straight one. */
export const routeSteps = (a: RoutePoint, b: RoutePoint, frame: GridFrame): number =>
  (isHexGrid(frame) ? hexDistance(a, b, frame) : calcGridDistance(Math.abs(a.x - b.x), Math.abs(a.y - b.y), 1, 'flat'));

/** Hours on foot as the clock counts them, in minutes: to the next five. */
export const fiveMinutes = (hours: number): number => Math.round((hours * 60) / 5) * 5;

/** SRD 5.1, Travel Pace: a day's march. Past it each hour is a forced march. */
export const MARCH_HOURS = 8;

/**
 * How many more hours they walk. `named` is the day's length the DM chose, `walked` what is behind them today. Within an ordinary
 * day the hours named are walked as named (the day window names those of the way ahead); past it they count the whole day. A march that had ended for
 * the night and goes on without a rest begins them anew.
 */
export const hoursOpen = (named: number, walked: number, nightFell: boolean): number =>
  (nightFell ? named : Math.max(named - walked, Math.min(named, Math.max(0, MARCH_HOURS - walked))));

/** The sight round one cell of the trail in cells: past the rim of the cell they stand in. */
export const sightCells = (feetPerSquare: number): number => (SEEN_MILES * FEET_PER_MILE) / feetPerSquare + 0.5;

/**
 * How much further than round a cell of the way the fog may open round the next one, for each cell between their middles. A third:
 * steeper, the strip ends in a wall beside the place, which says that something is there. Two cells of it draw in over six.
 */
const OPENS_PER_CELL = 1 / 3;

/**
 * How far round each cell of a way the fog opens, in cells. Names and castles are often printed in the map's picture, so the
 * ground of a place still hidden (`ground` cells round it) stays covered: each cell opens only up to it. The edge draws in and
 * out again bit by bit along the way, so neither a round hole nor a narrow notch stands in the open ground and points to it.
 */
export function openedAlong(way: readonly { x: number; y: number }[], hidden: ReadonlyArray<{ x: number; y: number; ground: number }>, sight: number, frame: GridFrame): number[] {
  const at = way.map((cell) => cellCentre(cell, frame));
  const between = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.hypot(p.x - q.x, p.y - q.y) / frame.gridSize;
  const places = hidden.map((place) => ({ ...cellCentre(place, frame), ground: place.ground }));
  const open = at.map((cell) => places.reduce((far, p) => Math.max(0, Math.min(far, between(p, cell) - p.ground - 0.5)), sight));
  const noFurtherThan = (i: number, beside: number) => { open[i] = Math.min(open[i]!, open[beside]! + OPENS_PER_CELL * between(at[i]!, at[beside]!)); };
  for (let i = 1; i < open.length; i++) noFurtherThan(i, i - 1);
  for (let i = open.length - 2; i >= 0; i--) noFurtherThan(i, i + 1);
  return open;
}
