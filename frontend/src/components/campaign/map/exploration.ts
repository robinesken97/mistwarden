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

import { holdsMark, MARK_ALPHA, markCanvas } from './canvasMark';
import type { WallSegment } from '@/types/walls';
import { emptyParts, type PartRaster } from '@/utils/exploredParts';

/** Mutable holder for a persistent scratch canvas (a React ref works). */
export interface ScratchHolder {
  current: HTMLCanvasElement | null;
}

/** Alpha (0–255) at or above which a part counts as explored. */
export const EXPLORED_ALPHA = 64;

/** A box in map pixels. */
export interface MapBox { left: number; top: number; right: number; bottom: number }

/** The box of the raster that can hold new ground: inside `sight`, and only as far as something in it is not in `known` yet. Null where nothing can. */
function unknownBox({ cols, rows, parts: known }: PartRaster & { parts?: Uint8Array }, sight: (MapBox & { width: number; height: number }) | undefined): { x: number; y: number; w: number; h: number } | null {
  // A part more on every side: its middle is what is read, and the mask is scaled to the raster.
  const from = (at: number, of: number, n: number) => Math.max(0, Math.floor((at / of) * n) - 1);
  const to = (at: number, of: number, n: number) => Math.min(n, Math.ceil((at / of) * n) + 1);
  const [x0, x1] = sight ? [from(sight.left, sight.width, cols), to(sight.right, sight.width, cols)] : [0, cols];
  const [y0, y1] = sight ? [from(sight.top, sight.height, rows), to(sight.bottom, sight.height, rows)] : [0, rows];
  if (x1 <= x0 || y1 <= y0) return null;
  if (!known) return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  let [left, right, top, bottom] = [cols, -1, rows, -1];
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = y * cols + x;
      if ((known[i >> 3] & (1 << (i & 7))) !== 0) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      bottom = y;
    }
  }
  return right < 0 ? null : { x: left, y: top, w: right + 1 - left, h: bottom + 1 - top };
}

/**
 * The parts of the raster the coverage mask, which spans the map, lights at
 * their middle. Returns null if the scratch canvas cannot give a 2D context.
 *
 * Every read hands out a new buffer, a megabyte on a large map at every step of a token. So only the box is read that can
 * hold something new: with `parts` in the raster those not among them, and with `sight` what the viewers reach at most. Parts
 * outside it are left out.
 */
export function exploredPartsFromCoverage(
  coverage: HTMLCanvasElement,
  raster: PartRaster & { parts?: Uint8Array },
  scratch: ScratchHolder,
  createCanvas: () => HTMLCanvasElement = () => document.createElement('canvas'),
  sight?: MapBox & { width: number; height: number },
): Uint8Array | null {
  const { cols, rows } = raster;
  const parts = emptyParts({ cols, rows });
  if (parts.length === 0) return parts;
  if (!scratch.current || scratch.current.width !== cols || scratch.current.height !== rows) {
    scratch.current = createCanvas();
    scratch.current.width = cols;
    scratch.current.height = rows;
  }
  const ctx = scratch.current.getContext('2d');
  if (!ctx) return null;
  const box = unknownBox(raster, sight);
  if (!box) return parts;
  ctx.clearRect(0, 0, cols, rows);
  // Unsmoothed, each pixel is the mask at the part's middle; an average would
  // remember a part of which only some was seen.
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(coverage, 0, 0, cols, rows);
  const { data } = ctx.getImageData(box.x, box.y, box.w, box.h);
  for (let y = 0; y < box.h; y++) {
    for (let x = 0; x < box.w; x++) {
      if (data[(y * box.w + x) * 4 + 3] < EXPLORED_ALPHA) continue;
      const i = (box.y + y) * cols + box.x + x;
      parts[i >> 3] |= 1 << (i & 7);
    }
  }
  return parts;
}

/** Remembered ground, ready to be drawn over the map (layers/drawLights.ts). */
export interface MemoryPicture {
  /**
   * What shows of the remembered ground, one pixel per corner between parts,
   * so one more across and down than the raster has: half at its outline, none
   * a part further out, full a part further in. Drawn smoothed, each pixel's
   * middle on its corner, and what it lacks taken twice, nothing shows beyond
   * the outline. A canvas the browser has emptied shows nothing.
   */
  corners: HTMLCanvasElement;
  /** By wall, quads (four corners each, x then y, in map pixels) between remembered ground and the wall it ends at: it ends on the wall, at full. */
  upToWalls: readonly (readonly number[])[];
  /** By wall, quads just behind it, where a part that lies across it sticks out. */
  behindWalls: readonly (readonly number[])[];
}

/** How far a corner looks around for unseen parts, and their weights: a tent of two boxes, three and four parts wide. */
const BLUR = [1, 2, 3, 3, 2, 1];
const BLUR_SUM = 12;
/** The share of seen parts around it up to which a corner shows nothing: at a straight outline half are, more in its steps. */
const OUTLINE_SHARE = 0.66;
/** Parts behind a wall the ground ends at: the one the wall crosses or touches, and those the blur reaches after it. They count as seen, so nothing fades towards the wall. */
const BEHIND_WALL = 2;
const FAR_BEHIND_WALL = 3;

/** Side of the tiles the picture is worked out in, in parts. More than a part reaches: 6 to the marks behind a wall, 3 from there with the blur. */
const TILE = 16;

type SightWall = Pick<WallSegment, 'x1' | 'y1' | 'x2' | 'y2'>;
type MapPx = { w: number; h: number };

/** The memory's picture while it grows: `picture` is the last one, a new object after each change, on the same canvas. */
interface KeptMemory extends PartRaster {
  walls: readonly SightWall[];
  map: MapPx;
  parts: Uint8Array;
  /** Per part: 0 unseen, 1 remembered, then the parts behind walls. */
  kind: Uint8Array;
  corners: HTMLCanvasElement;
  upToWalls: number[][];
  behindWalls: number[][];
  picture: MemoryPicture | null;
}

/**
 * Turns the remembered parts into their picture, null when nothing is
 * remembered. It keeps the last picture and works out again only the tiles
 * around what came to it: a walk adds a little every 300 ms, and the whole
 * takes over 100 ms on the largest maps. It starts afresh when parts are gone
 * or the raster, the walls or the map's size change. `walls` are those that
 * block sight, `map` is its size in map pixels.
 */
export function createMemoryPainter() {
  let kept: KeptMemory | null = null;
  return (memory: PartRaster & { parts: Uint8Array }, walls: readonly SightWall[], map: MapPx): MemoryPicture | null => {
    const { cols, rows, parts } = memory;
    const goesOn = kept !== null && kept.cols === cols && kept.rows === rows && kept.walls === walls
      && kept.map.w === map.w && kept.map.h === map.h && !anyGone(kept.parts, parts)
      // Emptied by the browser it hides what it held: the whole is painted again with this ground.
      && holdsMark(kept.corners);
    if (!goesOn || !kept) {
      const corners = document.createElement('canvas');
      corners.width = cols + 1;
      corners.height = rows + 1;
      const ctx = corners.getContext('2d');
      if (ctx) markCanvas(ctx);
      kept = {
        cols, rows, walls, map, corners, parts: emptyParts(memory), kind: new Uint8Array(cols * rows),
        upToWalls: walls.map(() => []), behindWalls: walls.map(() => []), picture: null,
      };
    }
    if (paintMore(kept, parts)) kept.picture = { corners: kept.corners, upToWalls: kept.upToWalls, behindWalls: kept.behindWalls };
    kept.parts = parts;
    return kept.picture;
  };
}

/** Whether `now` lacks a part of `was`. */
function anyGone(was: Uint8Array, now: Uint8Array): boolean {
  for (let i = 0; i < was.length; i++) if (was[i] & ~now[i]) return true;
  return false;
}

/** Bring the kept picture up to `parts`, which holds all it shows. False when nothing came to it. */
function paintMore(kept: KeptMemory, parts: Uint8Array): boolean {
  const { cols, rows, kind, map } = kept;
  // One more part than the raster has: the corners'.
  const across = Math.floor(cols / TILE) + 1;
  const down = Math.floor(rows / TILE) + 1;
  /** The tiles around a change, all that can look different. */
  const near = new Uint8Array(across * down);
  let any = false;
  for (let b = 0; b < parts.length; b++) {
    const fresh = parts[b] & ~kept.parts[b];
    if (!fresh) continue;
    any = true;
    for (let bit = 0; bit < 8; bit++) {
      if (!(fresh & (1 << bit))) continue;
      const i = b * 8 + bit;
      kind[i] = 1;
      const x = i % cols;
      const tx = Math.floor(x / TILE);
      const ty = Math.floor((i - x) / cols / TILE);
      if (near[ty * across + tx] === 2) continue;
      for (let y = Math.max(0, ty - 1); y <= Math.min(down - 1, ty + 1); y++) {
        for (let x = Math.max(0, tx - 1); x <= Math.min(across - 1, tx + 1); x++) near[y * across + x] ||= 1;
      }
      near[ty * across + tx] = 2;
    }
  }
  if (!any) return false;

  /** Call `paint` with each run of near tiles in a row, in parts: left, top, right, bottom. */
  const eachRun = (paint: (x0: number, y0: number, x1: number, y1: number) => void) => {
    for (let ty = 0; ty < down; ty++) {
      for (let tx = 0; tx < across; tx++) {
        if (!near[ty * across + tx]) continue;
        const start = tx;
        while (tx < across && near[ty * across + tx]) tx++;
        paint(start * TILE, ty * TILE, tx * TILE, (ty + 1) * TILE);
      }
    }
  };
  // What was behind a wall can be seen ground now, or lie behind none.
  eachRun((x0, y0, x1, y1) => {
    for (let y = y0; y < Math.min(y1, rows); y++) {
      for (let i = y * cols + x0; i < y * cols + Math.min(x1, cols); i++) if (kind[i] !== 1) kind[i] = 0;
    }
  });
  const partW = map.w / cols;
  const partH = map.h / rows;
  const tileOf = (v: number, part: number, count: number) => Math.min(count - 1, Math.max(0, Math.floor(v / part / TILE)));
  kept.walls.forEach((wall, w) => {
    const [left, right] = wall.x1 < wall.x2 ? [wall.x1, wall.x2] : [wall.x2, wall.x1];
    const [top, bottom] = wall.y1 < wall.y2 ? [wall.y1, wall.y2] : [wall.y2, wall.y1];
    for (let ty = tileOf(top - 3 * partH, partH, down); ty <= tileOf(bottom + 3 * partH, partH, down); ty++) {
      for (let tx = tileOf(left - 3 * partW, partW, across); tx <= tileOf(right + 3 * partW, partW, across); tx++) {
        if (!near[ty * across + tx]) continue;
        [kept.upToWalls[w], kept.behindWalls[w]] = meetWall(kept, wall, partW, partH);
        return;
      }
    }
  });
  const ctx = kept.corners.getContext('2d');
  eachRun((x0, y0, x1, y1) => paintCorners(ctx, kept, x0, y0, Math.min(x1, cols + 1), Math.min(y1, rows + 1)));
  return true;
}

/** Mark the parts behind a wall that remembered ground ends at, and return the quads up to it and behind it. */
function meetWall({ cols, rows, kind }: KeptMemory, { x1, y1, x2, y2 }: SightWall, partW: number, partH: number): [number[], number[]] {
  const upTo: number[] = [];
  const behind: number[] = [];
  const length = Math.hypot(x2 - x1, y2 - y1);
  const pieces = Math.ceil(length / partW);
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
      const quad = (from: number, to = from) => [x, y, x + dx, y + dy, x + dx + nx * to, y + dy + ny * to, x + nx * from, y + ny * from];
      // To a point at the ends, or its corner would stick out of the soft edge too.
      upTo.push(...quad(endsHere[i - 1] ? 1.25 * side : 0, endsHere[i + 1] ? 1.25 * side : 0));
      // What the wall's own parts show there reaches further beside a slanted wall: as far as nothing was seen.
      behind.push(...quad((kind[partAt(i, -1.5 * side)] === 1 ? -1 : -1.75) * side));
      for (const across of [0.25, 0.75, 1.25, 1.75, 2.25, 2.75]) {
        const part = partAt(i, -across * side);
        if (part >= 0 && (kind[part] === 0 || kind[part] === FAR_BEHIND_WALL)) kind[part] = across < 0.5 ? BEHIND_WALL : FAR_BEHIND_WALL;
      }
    }
  }
  return [upTo, behind];
}

/** Work out and draw the corners from (x0, y0) up to, not including, (x1, y1). */
function paintCorners(ctx: CanvasRenderingContext2D | null, { cols, rows, kind }: KeptMemory, x0: number, y0: number, x1: number, y1: number): void {
  const image = ctx?.createImageData(x1 - x0, y1 - y0);
  if (!ctx || !image) return;
  // Past the map there is nothing to fade towards: the part at its edge counts again.
  const within = (v: number, count: number) => Math.min(Math.max(v, 0), count - 1);
  const seen = (x: number, y: number) => {
    const k = kind[within(y, rows) * cols + within(x, cols)];
    return k === 1 || k === BEHIND_WALL;
  };
  // Each row of parts summed across, kept for the rows of corners it is needed in.
  const sums = Array.from(BLUR, () => new Uint8Array(x1 - x0));
  const sumRow = (y: number) => {
    const into = sums[(y + BLUR.length) % BLUR.length];
    const start = within(y, rows) * cols;
    for (let x = x0; x < x1; x++) {
      let sum = 0;
      for (let b = 0; b < BLUR.length; b++) if (kind[start + within(x + b - 3, cols)] !== 0) sum += BLUR[b];
      into[x - x0] = sum;
    }
  };
  for (let y = y0 - 3; y < y0 + 2; y++) sumRow(y);
  for (let y = y0; y < y1; y++) {
    sumRow(y + 2);
    for (let x = x0; x < x1; x++) {
      let sum = 0;
      for (let b = 0; b < BLUR.length; b++) sum += BLUR[b] * sums[(y + b - 3 + BLUR.length) % BLUR.length][x - x0];
      const share = sum / BLUR_SUM ** 2;
      // Never on a part that was not seen, however narrow it is between others.
      const inside = seen(x - 1, y - 1) && seen(x, y - 1) && seen(x - 1, y) && seen(x, y);
      const over = 2 * ((inside ? share : Math.min(share, OUTLINE_SHARE)) - OUTLINE_SHARE);
      image.data[((y - y0) * (x1 - x0) + x - x0) * 4 + 3] = Math.floor((0.5 + over) * 255);
    }
  }
  // The mark holdsMark looks for stays.
  if (x0 === 0 && y0 === 0) image.data[3] = Math.max(image.data[3], MARK_ALPHA);
  ctx.putImageData(image, x0, y0);
}
