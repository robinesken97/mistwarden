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

/** The sight round one cell of the trail in cells: past the rim of the cell they stand in. */
export const sightCells = (feetPerSquare: number): number => (SEEN_MILES * FEET_PER_MILE) / feetPerSquare + 0.5;

/**
 * How far round one cell of the trail the fog opens, in cells. Names and castles are often printed in the map's picture, so the
 * ground of a place still hidden (`ground` cells round it) stays covered: each cell of the trail opens only up to it. The edge
 * bends past it over the whole sight, so no round hole stands in the open ground and points to it.
 */
export function openedAround(cell: { x: number; y: number }, hidden: ReadonlyArray<{ x: number; y: number; ground: number }>, sight: number, frame: GridFrame): number {
  const at = cellCentre(cell, frame);
  return hidden.reduce((open, place) => {
    const p = cellCentre(place, frame);
    return Math.max(0, Math.min(open, Math.hypot(p.x - at.x, p.y - at.y) / frame.gridSize - place.ground - 0.5));
  }, sight);
}
