// ============================================
// Explored memory: which parts of the map a player's vision has covered.
//
// Read off the coverage mask the lighting layer already builds, one sample at
// the middle of each part of the memory's raster (utils/exploredParts.ts).
// Every light, sense, wall, fog and magical darkness is in that mask, so
// whatever shaped what was seen shapes what is remembered. A part counts only
// if it was itself lit: a quarter is where dim light ends at its radius, and
// the disc a token always sees on its own square qualifies.
//
// Pure: no React. The scratch canvas persists between reports (the caller
// passes a holder), since a canvas of the raster's size is cheap but not free.
// ============================================

import { emptyParts, hasPart, type PartRaster } from '@/utils/exploredParts';

/** Mutable holder for a persistent scratch canvas (a React ref works). */
export interface ScratchHolder {
  current: HTMLCanvasElement | null;
}

/** Alpha (0–255) at or above which a part counts as explored. */
export const EXPLORED_ALPHA = 64;

/**
 * The parts of the raster the coverage mask, which spans the map, lights at
 * their middle. Returns null if the scratch canvas cannot give a 2D context.
 */
export function exploredPartsFromCoverage(
  coverage: HTMLCanvasElement,
  { cols, rows }: PartRaster,
  scratch: ScratchHolder,
  createCanvas: () => HTMLCanvasElement = () => document.createElement('canvas')
): Uint8Array | null {
  const parts = emptyParts({ cols, rows });
  if (parts.length === 0) return parts;
  if (!scratch.current || scratch.current.width !== cols || scratch.current.height !== rows) {
    scratch.current = createCanvas();
    scratch.current.width = cols;
    scratch.current.height = rows;
  }
  const ctx = scratch.current.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, cols, rows);
  // Unsmoothed, each pixel is the mask at the part's middle; an average would
  // remember a part of which only some was seen.
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(coverage, 0, 0, cols, rows);
  const { data } = ctx.getImageData(0, 0, cols, rows);
  for (let i = 0; i < cols * rows; i++) {
    if (data[i * 4 + 3] >= EXPLORED_ALPHA) parts[i >> 3] |= 1 << (i & 7);
  }
  return parts;
}

/** Remembered ground as a picture, one pixel per part: opaque where it is remembered, clear elsewhere. Null when nothing is. */
export function memoryPicture({ cols, rows, parts }: PartRaster & { parts: Uint8Array }): HTMLCanvasElement | null {
  if (!parts.some((byte) => byte !== 0)) return null;
  const picture = document.createElement('canvas');
  picture.width = cols;
  picture.height = rows;
  const ctx = picture.getContext('2d');
  if (!ctx) return null;
  const image = ctx.createImageData(cols, rows);
  for (let i = 0; i < cols * rows; i++) {
    if (hasPart(parts, i)) image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return picture;
}
