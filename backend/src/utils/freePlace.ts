// Added for Mistwarden on 2027-01-02.
/** The nearest place a creature can stand in: where it is, or the first place around it that no other creature takes (SRD 5.1, "the nearest unoccupied space"). */

import { cellOnMap, hexDistance, isHexGrid, type GridFrame } from './tokenCentre';

export interface Standing { position: { x: number; y: number }; size?: { width: number; height: number } | null }
const sizeOf = (t: Standing) => ({ width: t.size?.width ?? 1, height: t.size?.height ?? 1 });

/** Whether two creatures stand on the same ground. */
export const meets = (a: Standing, b: Standing, hex: boolean): boolean => {
  if (hex) return a.position.x === b.position.x && a.position.y === b.position.y;
  const [s, o] = [sizeOf(a), sizeOf(b)];
  return a.position.x < b.position.x + o.width && b.position.x < a.position.x + s.width && a.position.y < b.position.y + o.height && b.position.y < a.position.y + s.height;
};

/**
 * Where `self` can stand, the nearest to `self.position` first; that place itself where it is free, or where nothing on the map is.
 * `others`: the creatures that take their space. `walled`: whether a wall lies between the two places; one beyond a wall is taken
 * only where no other is free. `within`: no farther than this many squares, where given.
 * `beyond: false`: never beyond a wall, and then that place itself, taken as it is.
 */
export function nearestFreePlace(self: Standing, others: readonly Standing[], frame: GridFrame, walled: (to: { x: number; y: number }) => boolean = () => false, within?: number, beyond = true): { x: number; y: number } {
  const hex = isHexGrid(frame);
  const size = sizeOf(self);
  const fits = (position: { x: number; y: number }): boolean => (hex ? cellOnMap(position, frame)
    : position.x >= 0 && position.y >= 0 && position.x + size.width <= frame.width && position.y + size.height <= frame.height);
  const free = (position: { x: number; y: number }): boolean => fits(position) && !others.some((o) => meets({ position, size }, o, hex));
  if (free(self.position)) return self.position;
  const from = self.position;
  const far = (p: { x: number; y: number }) => (hex ? hexDistance(from, p, frame) : Math.max(Math.abs(p.x - from.x), Math.abs(p.y - from.y)));
  const places: Array<{ x: number; y: number; d: number; e: number }> = [];
  // Hexes of a map reach a little past its squares' count: cellOnMap says which are on it.
  for (let y = hex ? -2 : 0; y <= Math.ceil(frame.height) + (hex ? Math.ceil(frame.height / 4) : 0); y++) {
    for (let x = hex ? -2 : 0; x <= Math.ceil(frame.width) + (hex ? Math.ceil(frame.width / 4) : 0); x++) {
      const d = far({ x, y });
      if (d > 0 && (within === undefined || d <= within)) places.push({ x, y, d, e: Math.hypot(x - from.x, y - from.y) });
    }
  }
  places.sort((a, b) => a.d - b.d || a.e - b.e || a.y - b.y || a.x - b.x);
  const open = places.filter(free);
  const found = open.find((p) => !walled(p)) ?? (beyond ? open[0] : undefined);
  return found ? { x: found.x, y: found.y } : from;
}
