// Added for Mistwarden on 2027-01-02.
/**
 * Where the tour's card stands: clear of what its step asks for, explains or has just produced, with 8 px of air. The boxes
 * come in levels, the ones that give way first at the front; with no free place at any level the card folds (TableTour.tsx).
 */

import type { Box } from '@/utils/weather';
import { AIR, coveredBy } from '../map/cardParts';

export interface Size { width: number; height: number }
export interface Spot { x: number; y: number }

/** Every place worth a try in `room`: the wish and the one stood at, the room's corners, and beside each box. The nearest to the wish first. */
function places(wish: Spot, size: Size, room: Box, boxes: readonly Box[]): Spot[] {
  const along = (at: number, from: number, length: number, own: number, sides: [number, number][]) => {
    const last = from + length - own;
    const inside = Math.max(from, Math.min(at, last));
    return [...new Set([inside, from, last, ...sides.flatMap(([start, end]) => [start - AIR - own, end + AIR])])].filter((v) => v >= from && v <= Math.max(from, last));
  };
  const xs = along(wish.x, room.x, room.width, size.width, boxes.map((b) => [b.x, b.x + b.width]));
  const ys = along(wish.y, room.y, room.height, size.height, boxes.map((b) => [b.y, b.y + b.height]));
  const away = (p: Spot) => Math.hypot(p.x - wish.x, p.y - wish.y);
  return xs.flatMap((x) => ys.map((y) => ({ x, y }))).sort((a, b) => away(a) - away(b));
}

/** The place nearest `wish` that is clear at the first level that has one; `stay`: where the card stands already, kept while it is clear. */
export function freePlace(wish: Spot, size: Size, room: Box, levels: readonly (readonly Box[])[], stay?: Spot | null): Spot | null {
  for (const boxes of levels) {
    const clear = (at: Spot) => at.x >= room.x && at.y >= room.y && at.x + size.width <= room.x + room.width && at.y + size.height <= room.y + room.height
      && coveredBy({ ...at, ...size }, boxes) === 0;
    const place = stay && clear(stay) ? stay : places(wish, size, room, boxes).find(clear);
    if (place) return place;
  }
  return null;
}

/** With no free place left: where it covers the least of them, and how much. */
export const leastPlace = (wish: Spot, size: Size, room: Box, boxes: readonly Box[]): { at: Spot; covers: number } =>
  places(wish, size, room, boxes).map((at) => ({ at, covers: coveredBy({ ...at, ...size }, boxes) })).reduce((best, next) => (next.covers < best.covers ? next : best));
