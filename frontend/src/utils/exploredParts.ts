// Added for Mistwarden on 2026-12-26.
/**
 * The raster of a player's explored memory: every grid square cut into parts,
 * one bit a part, so what was seen keeps the shape of the light and the sight
 * that showed it instead of whole squares.
 *
 * The raster is the map's frame, not the grid's squares: part (0, 0) starts
 * at the frame's corner wherever the grid is offset to.
 *
 * This file exists twice, in backend/src/utils and frontend/src/utils, and a
 * test keeps the two copies identical: both sides must number the parts alike.
 */

/** The most parts one map's memory has: 500 KB of bits. */
export const MAX_EXPLORED_PARTS = 4_000_000;

/** Parts along a square's side: 8, or 4 on a map 8 would take past the limit (from about 250 by 250 squares). */
export function partsPerSquare(map: { width: number; height: number }): number {
  return map.width * map.height * 64 <= MAX_EXPLORED_PARTS ? 8 : 4;
}

export type PartRaster = { cols: number; rows: number };

/** The raster of a map of `width` by `height` squares. */
export function partRaster(map: { width: number; height: number }): PartRaster {
  const n = partsPerSquare(map);
  return { cols: map.width * n, rows: map.height * n };
}

/** What lays the parts over the picture, as one word: a report names the one it was made on, so a map resized since refuses it. */
export function memoryFrame(map: { width: number; height: number; gridSize: number; pictureWidth?: number | null; pictureHeight?: number | null }): string {
  return [map.width, map.height, map.gridSize, map.pictureWidth ?? '-', map.pictureHeight ?? '-'].join(' ');
}

/** An empty raster: a bit a part, row by row, a byte's lowest bit first. */
export function emptyParts({ cols, rows }: PartRaster): Uint8Array {
  return new Uint8Array(Math.ceil((cols * rows) / 8));
}

/** Whether part `i` is set. */
export function hasPart(parts: Uint8Array, i: number): boolean {
  return (parts[i >> 3] & (1 << (i & 7))) !== 0;
}

/**
 * The set parts as numbers in pairs: how many unset parts to pass over, then
 * how many set ones follow.
 */
export function runsOf(parts: Uint8Array): number[] {
  const total = parts.length * 8;
  const runs: number[] = [];
  let end = 0;
  let i = 0;
  while (i < total) {
    if ((i & 7) === 0 && parts[i >> 3] === 0) { i += 8; continue; }
    if (!hasPart(parts, i)) { i++; continue; }
    const start = i;
    while (i < total && ((i & 7) === 0 && parts[i >> 3] === 255 || hasPart(parts, i))) {
      i += (i & 7) === 0 && parts[i >> 3] === 255 ? 8 : 1;
    }
    runs.push(start - end, i - start);
    end = i;
  }
  return runs;
}

/** Set the parts `runs` names (runsOf). What lies past the raster's `total` parts is passed over. */
export function addRuns(parts: Uint8Array, runs: readonly number[], total: number): void {
  let i = 0;
  for (let r = 0; r + 1 < runs.length && i < total; r += 2) {
    i += runs[r];
    const end = Math.min(total, i + runs[r + 1]);
    while (i < end) {
      if ((i & 7) === 0 && end - i >= 8) { parts[i >> 3] = 255; i += 8; }
      else { parts[i >> 3] |= 1 << (i & 7); i++; }
    }
  }
}

/** The parts of `seen` that `known` does not hold, or null when it holds them all. */
export function newParts(seen: Uint8Array, known: Uint8Array): Uint8Array | null {
  let any = 0;
  const fresh = seen.map((byte, i) => {
    const more = byte & ~known[i];
    any |= more;
    return more;
  });
  return any ? fresh : null;
}

/** Add the parts of `more` to `parts`. */
export function addParts(parts: Uint8Array, more: Uint8Array): void {
  for (let i = 0; i < parts.length; i++) parts[i] |= more[i];
}
