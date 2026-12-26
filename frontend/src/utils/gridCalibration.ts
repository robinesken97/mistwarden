// ============================================
// Grid calibration: from two cell centres tapped on a picture that has its
// own printed grid to the map's grid fields.
//
// Everything is measured in the picture's own pixels (whatever copy of it
// the GM aligned on; only ratios matter). The map frame stretches the
// picture, so a printed pitch of 117.35 pixels on a picture 4000 pixels
// wide is 34.08 cells across, and a whole number of cells never fits it.
// The calibration therefore also gives the picture its own size in map
// pixels (pictureWidth, pictureHeight): the pitch lands exactly on gridSize
// and the frame is the whole cells that cover the picture.
//
// The lattice conventions are utils/tokenCentre.ts's: squares have lines at
// the offset plus whole squares; a pointy hex lattice has rows √3/2·g
// apart, every odd row half a hex right, the centre of cell (0, 0) at
// (offsetX + g/2, offsetY + g/√3); a flat one is the same turned.
// ============================================

import { MAP_LIMITS } from '@/constants/mapLimits';
import type { GridType } from '@/utils/tokenCentre';

export interface Point { x: number; y: number }

export interface CalibrationInput {
  gridType: GridType;
  /** The picture's size in the pixels the points are in. */
  imageWidth: number;
  imageHeight: number;
  /** The centre of one cell, and of another `cells` cells away along a line of cells. */
  first: Point;
  second: Point;
  cells: number;
}

export interface Calibration {
  /** Distance between neighbouring cell centres, in picture pixels. */
  pitch: number;
  gridSize: number;
  gridOffsetX: number;
  gridOffsetY: number;
  width: number;
  height: number;
  /** The picture's size in map pixels, so its printed grid lies on the drawn one. */
  pictureWidth: number;
  pictureHeight: number;
  /** Degrees the line between the points is off the nearest line of cells; large means a wrong point. */
  offAxis: number;
}

const SQRT3 = Math.sqrt(3);
const round2 = (v: number) => Math.round(v * 100) / 100;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
/** `v` moved by whole periods into [-period/2, period/2). */
const withinHalf = (v: number, period: number) => v - period * Math.round(v / period);

/** The directions along which neighbouring cells lie, in degrees from the x axis, modulo 180. */
const LINES: Record<GridType, readonly number[]> = {
  square: [0, 90],
  hexPointy: [0, 60, 120],
  hexFlat: [90, 30, 150],
};

/** How far the line from `a` to `b` is from every line of cells of the grid, in degrees. */
export function offAxisDegrees(gridType: GridType, a: Point, b: Point): number {
  const angle = ((Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI + 180) % 180;
  return Math.min(...LINES[gridType].map((d) => Math.min(Math.abs(angle - d), 180 - Math.abs(angle - d))));
}

/** The distance between the two points over the cells between them: the grid's pitch in picture pixels. */
export const pitchOf = (first: Point, second: Point, cells: number): number =>
  cells > 0 ? Math.hypot(second.x - first.x, second.y - first.y) / cells : 0;

/** Null when the points or the count make no grid. */
export function calibrate(input: CalibrationInput): Calibration | null {
  const { gridType, imageWidth, imageHeight, first, second, cells } = input;
  const pitch = pitchOf(first, second, cells);
  if (!(pitch > 0) || !(imageWidth > 0) || !(imageHeight > 0)) return null;

  const gridSize = round2(clamp(pitch, MAP_LIMITS.minGridSize, MAP_LIMITS.maxGridSize));
  // Map pixels per picture pixel; the picture and the grid scale together.
  const s = gridSize / pitch;
  const cx = first.x * s;
  const cy = first.y * s;
  const r = gridSize / SQRT3; // centre to corner of a hex
  const row = (gridSize * SQRT3) / 2; // distance between lines of hexes

  let ox: number;
  let oy: number;
  if (gridType === 'square') {
    ox = withinHalf(cx - gridSize / 2, gridSize);
    oy = withinHalf(cy - gridSize / 2, gridSize);
  } else if (gridType === 'hexPointy') {
    // The tapped hex is taken as a hex of row 0; whole rows up, and half a hex
    // sideways for every odd one, keep the offset small and the lattice the same.
    const m = Math.floor((cy - r) / row);
    oy = cy - r - m * row;
    ox = withinHalf(cx - gridSize / 2 + (Math.abs(m) % 2 === 1 ? gridSize / 2 : 0), gridSize);
  } else {
    const m = Math.floor((cx - r) / row);
    ox = cx - r - m * row;
    oy = withinHalf(cy - gridSize / 2 + (Math.abs(m) % 2 === 1 ? gridSize / 2 : 0), gridSize);
  }

  const pictureWidth = imageWidth * s;
  const pictureHeight = imageHeight * s;
  return {
    pitch,
    gridSize,
    gridOffsetX: round2(ox),
    gridOffsetY: round2(oy),
    // A picture that ends part-way into a cell is covered by the whole cell.
    width: clamp(Math.ceil(imageWidth / pitch - 1e-6), MAP_LIMITS.minSide, MAP_LIMITS.maxSide),
    height: clamp(Math.ceil(imageHeight / pitch - 1e-6), MAP_LIMITS.minSide, MAP_LIMITS.maxSide),
    pictureWidth: round2(pictureWidth),
    pictureHeight: round2(pictureHeight),
    offAxis: offAxisDegrees(gridType, first, second),
  };
}

/** Both points moved together, which moves the grid and keeps its pitch. */
export function nudgePoints(first: Point, second: Point, dx: number, dy: number): { first: Point; second: Point } {
  return { first: { x: first.x + dx, y: first.y + dy }, second: { x: second.x + dx, y: second.y + dy } };
}

/**
 * The second point moved along the line from the first so the pitch changes
 * by `delta` picture pixels; the first point stays, so the grid grows from it.
 */
export function nudgePitch(first: Point, second: Point, cells: number, delta: number): Point {
  const len = Math.hypot(second.x - first.x, second.y - first.y);
  if (!(len > 0) || !(cells > 0)) return second;
  const k = (len + delta * cells) / len;
  return { x: first.x + (second.x - first.x) * k, y: first.y + (second.y - first.y) * k };
}

/** Where the picture's edge goes along one axis of the aligning view: centred where it is smaller than the box, else not past the box's edges. */
export const placeAxis = (t: number, extent: number, box: number) => (extent <= box ? (box - extent) / 2 : Math.min(0, Math.max(box - extent, t)));

/** The aligning view in a box that changed size: a picture shown whole stays whole, a zoomed one keeps the same spot in the middle. */
export function reframe(
  view: { k: number; tx: number; ty: number },
  was: { w: number; h: number; fit: number },
  now: { w: number; h: number; fit: number },
  imageWidth: number,
  imageHeight: number,
) {
  const k = view.k <= was.fit * 1.001 ? now.fit : Math.max(view.k, now.fit);
  return {
    k,
    tx: placeAxis(view.tx + (now.w - was.w) / 2, imageWidth * k, now.w),
    ty: placeAxis(view.ty + (now.h - was.h) / 2, imageHeight * k, now.h),
  };
}
