// Added for Mistwarden on 2026-12-26.
/**
 * A player's explored memory of a map as it is stored and sent: the raster of
 * exploredParts.ts, deflated in the row and as runs or plain bits on the wire.
 */

import { deflateRawSync, inflateRawSync } from 'zlib';
import { emptyParts, hasPart, partRaster, runsOf, type PartRaster } from './exploredParts';
import { squareOrigin, type GridFrame } from './tokenCentre';
import type { FogState } from '../types/walls';

export type MemoryMap = Pick<GridFrame, 'width' | 'height' | 'gridSize' | 'gridOffsetX' | 'gridOffsetY'>;

/** The row's `explored`: the raster's size and its bits, deflated, in base64. */
export type StoredMemory = PartRaster & { bits: string };

export function storedMemory(map: MemoryMap, parts: Uint8Array): StoredMemory {
  return { ...partRaster(map), bits: deflateRawSync(parts).toString('base64') };
}

/** `index` kept within [0, count - 1]: the squares along the frame's edges reach to the edge. */
const within = (index: number, count: number) => Math.min(Math.max(index, 0), count - 1);

/**
 * The parts a stored row holds on `map`. A row from before the raster holds a
 * flag a square (FogState): its squares count as seen whole. A row of another
 * raster than the map's, or one that cannot be read, holds nothing.
 */
export function readMemory(map: MemoryMap, stored: unknown): Uint8Array {
  const raster = partRaster(map);
  const parts = emptyParts(raster);
  const row = stored as Partial<StoredMemory & FogState> | null;
  if (typeof row?.bits === 'string') {
    if (row.cols !== raster.cols || row.rows !== raster.rows) return parts;
    try {
      const bits = inflateRawSync(Buffer.from(row.bits, 'base64'), { maxOutputLength: parts.length });
      return bits.length === parts.length ? bits : parts;
    } catch {
      return parts;
    }
  }
  const { revealed } = row ?? {};
  if (!Array.isArray(revealed) || row?.fogCols !== map.width || row.fogRows !== map.height || revealed.length !== map.width * map.height) return parts;
  const origin = squareOrigin(map);
  const size = map.width / raster.cols;
  const square = (i: number, from: number, count: number) => within(Math.floor((i + 0.5) * size - from / map.gridSize), count);
  for (let r = 0; r < raster.rows; r++) {
    const start = square(r, origin.y, map.height) * map.width;
    for (let c = 0; c < raster.cols; c++) {
      if (revealed[start + square(c, origin.x, map.width)] !== true) continue;
      const i = r * raster.cols + c;
      parts[i >> 3] |= 1 << (i & 7);
    }
  }
  return parts;
}

/**
 * A stored row on the grid `to`, from the grid `from`, as remapFog does for
 * fog: each new part takes the old one under its centre, as the picture lies
 * (kx and ky are what the edit moved every map pixel by). Ground past the old
 * frame is unseen.
 */
export function remapMemory(stored: unknown, from: MemoryMap, to: MemoryMap, kx: number, ky: number): Uint8Array {
  const old = readMemory(from, stored);
  const a = partRaster(from);
  const b = partRaster(to);
  const aPx = (from.width * from.gridSize) / a.cols;
  const bPx = (to.width * to.gridSize) / b.cols;
  const parts = emptyParts(b);
  for (let r = 0; r < b.rows; r++) {
    const oldRow = Math.floor(((r + 0.5) * bPx) / ky / aPx);
    if (oldRow >= a.rows) break;
    for (let c = 0; c < b.cols; c++) {
      const oldCol = Math.floor(((c + 0.5) * bPx) / kx / aPx);
      if (oldCol >= a.cols) break;
      if (!hasPart(old, oldRow * a.cols + oldCol)) continue;
      const i = r * b.cols + c;
      parts[i >> 3] |= 1 << (i & 7);
    }
  }
  return parts;
}

/** What is sent of memory: `whole` replaces what a page holds, otherwise the parts are added to it. */
export type SentMemory = PartRaster & { whole: boolean } & ({ runs: number[] } | { bits: string });

/** `parts` as sent: runs, or the plain bits in base64 where the runs would be longer. */
export function sentMemory(raster: PartRaster, parts: Uint8Array, whole: boolean): SentMemory {
  const runs = runsOf(parts);
  return {
    cols: raster.cols,
    rows: raster.rows,
    whole,
    ...(runs.length <= parts.length / 4 ? { runs } : { bits: Buffer.from(parts).toString('base64') }),
  };
}

