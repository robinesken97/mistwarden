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

import type { WallSegment } from '@/types/walls';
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

/** Remembered ground, ready to be drawn over the map (layers/drawLights.ts). */
export interface MemoryPicture {
  /**
   * How much of the remembered ground shows, one pixel per corner between
   * parts, so one more across and down than the raster has: nothing along the
   * outline, all of it three parts further in. Drawn smoothed, each pixel's
   * middle on its corner, no step of the raster shows.
   */
  corners: HTMLCanvasElement;
  /** Quads (four corners each, x then y, in map pixels) between remembered ground and the wall it ends at: it ends on the wall, at full. */
  upToWalls: readonly number[];
  /** Quads just behind such a wall, where a part that lies across it sticks out. */
  behindWalls: readonly number[];
}

/** How far a corner looks around for unseen parts, and their weights: a tent of two boxes, three and four parts wide. */
const BLUR = [1, 2, 3, 3, 2, 1];
const BLUR_SUM = 12;
/** The share of seen parts around it up to which a corner shows nothing: at a straight outline half are, more in its steps. */
const NOTHING_SHOWS = 0.62;
/** Parts behind a wall the ground ends at: the one the wall crosses or touches, and those the blur reaches after it. They count as seen, so nothing fades towards the wall. */
const BEHIND_WALL = 2;
const FAR_BEHIND_WALL = 3;

/** Null when nothing is remembered. `walls` are those that block sight; `map` is its size in map pixels. */
export function memoryPicture(
  { cols, rows, parts }: PartRaster & { parts: Uint8Array },
  walls: readonly Pick<WallSegment, 'x1' | 'y1' | 'x2' | 'y2'>[],
  map: { w: number; h: number }
): MemoryPicture | null {
  if (!parts.some((byte) => byte !== 0)) return null;
  const corners = document.createElement('canvas');
  corners.width = cols + 1;
  corners.height = rows + 1;
  const ctx = corners.getContext('2d');
  const image = ctx?.createImageData(cols + 1, rows + 1);
  if (!ctx || !image) return null;

  // 0 unseen, 1 remembered, then the parts behind walls.
  const kind = new Uint8Array(cols * rows);
  let [left, right, top, bottom] = [cols, 0, rows, 0];
  for (let i = 0; i < kind.length; i++) {
    if (!hasPart(parts, i)) continue;
    kind[i] = 1;
    const x = i % cols;
    const y = (i - x) / cols;
    left = Math.min(left, x);
    right = Math.max(right, x + 1);
    top = Math.min(top, y);
    bottom = y + 1;
  }

  const partW = map.w / cols;
  const partH = map.h / rows;
  const upToWalls: number[] = [];
  const behindWalls: number[] = [];
  for (const { x1, y1, x2, y2 } of walls) {
    const length = Math.hypot(x2 - x1, y2 - y1);
    const pieces = Math.ceil(length / partW);
    if (pieces === 0) continue;
    const dx = (x2 - x1) / pieces;
    const dy = (y2 - y1) / pieces;
    // Across the wall, one part long.
    const nx = (-(y2 - y1) / length) * partW;
    const ny = ((x2 - x1) / length) * partH;
    /** The part `across` parts from the middle of piece `i`, or -1 off the map. */
    const partAt = (i: number, across: number) => {
      const px = Math.floor((x1 + dx * (i + 0.5) + nx * across) / partW);
      const py = Math.floor((y1 + dy * (i + 0.5) + ny * across) / partH);
      return px >= 0 && py >= 0 && px < cols && py < rows ? py * cols + px : -1;
    };
    for (const side of [1, -1]) {
      const endsHere = Array.from({ length: pieces }, (_, i) =>
        kind[partAt(i, -0.75 * side)] !== 1 && kind[partAt(i, 0.75 * side)] === 1 && kind[partAt(i, 1.25 * side)] === 1);
      for (let i = 0; i < pieces; i++) {
        // A single piece is where the outline only meets the wall: it would stick out of the soft edge.
        if (!endsHere[i] || !(endsHere[i - 1] || endsHere[i + 1])) continue;
        const x = x1 + dx * i;
        const y = y1 + dy * i;
        const quad = (across: number) => [x, y, x + dx, y + dy, x + dx + nx * across, y + dy + ny * across, x + nx * across, y + ny * across];
        upToWalls.push(...quad(1.25 * side));
        // What the wall's own parts show there reaches further beside a slanted wall: as far as nothing was seen.
        behindWalls.push(...quad((kind[partAt(i, -1.5 * side)] === 1 ? -1 : -1.75) * side));
        for (const across of [0.25, 0.75, 1.25, 1.75, 2.25, 2.75]) {
          const part = partAt(i, -across * side);
          if (part >= 0 && (kind[part] === 0 || kind[part] === FAR_BEHIND_WALL)) kind[part] = across < 0.5 ? BEHIND_WALL : FAR_BEHIND_WALL;
        }
      }
    }
  }

  // Past the map there is nothing to fade towards: the part at its edge counts again.
  const within = (v: number, count: number) => Math.min(Math.max(v, 0), count - 1);
  const seen = (x: number, y: number) => {
    const k = kind[within(y, rows) * cols + within(x, cols)];
    return k === 1 || k === BEHIND_WALL;
  };
  // Each row of parts summed across, kept for the rows of corners it is needed in.
  const sums = Array.from(BLUR, () => new Uint8Array(cols + 1));
  const sumRow = (y: number) => {
    const into = sums[((y % BLUR.length) + BLUR.length) % BLUR.length];
    const start = within(y, rows) * cols;
    for (let x = left; x <= right; x++) {
      let sum = 0;
      for (let b = 0; b < BLUR.length; b++) if (kind[start + within(x + b - 3, cols)] !== 0) sum += BLUR[b];
      into[x] = sum;
    }
  };
  for (let y = top - 3; y < top + 2; y++) sumRow(y);
  for (let y = top; y <= bottom; y++) {
    sumRow(y + 2);
    for (let x = left; x <= right; x++) {
      let sum = 0;
      for (let b = 0; b < BLUR.length; b++) sum += BLUR[b] * sums[(y + b - 3 + BLUR.length) % BLUR.length][x];
      const shows = (sum / BLUR_SUM ** 2 - NOTHING_SHOWS) / (1 - NOTHING_SHOWS);
      if (shows > 0 && seen(x - 1, y - 1) && seen(x, y - 1) && seen(x - 1, y) && seen(x, y)) {
        image.data[(y * (cols + 1) + x) * 4 + 3] = Math.round(shows * 255);
      }
    }
  }
  ctx.putImageData(image, 0, 0);
  return { corners, upToWalls, behindWalls };
}
