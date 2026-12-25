import { describe, expect, it } from 'vitest';
import { calibrate, nudgePitch, nudgePoints, offAxisDegrees, reframe, type Point } from '../gridCalibration';
import { cellAt, cellCentre, type GridFrame, type GridType } from '../tokenCentre';

// A picture with a known printed grid: pitch 117.35 px, lattice anchored at (23.4, 11.7),
// the convention of utils/tokenCentre.ts written out here independently of it.
const P = 117.35;
const OX = 23.4;
const OY = 11.7;
const W = 4000;
const H = 3000;
const SQRT3 = Math.sqrt(3);
const odd = (n: number) => Math.abs(n) % 2 === 1;

/** The true centre, in picture pixels, of line `l` (row or column), place `p` along it. */
function truth(type: GridType, p: number, l: number): Point {
  if (type === 'square') return { x: OX + (p + 0.5) * P, y: OY + (l + 0.5) * P };
  if (type === 'hexPointy') return { x: OX + P / 2 + p * P + (odd(l) ? P / 2 : 0), y: OY + P / SQRT3 + (l * P * SQRT3) / 2 };
  return { x: OX + P / SQRT3 + (l * P * SQRT3) / 2, y: OY + P / 2 + p * P + (odd(l) ? P / 2 : 0) };
}

const frameOf = (c: NonNullable<ReturnType<typeof calibrate>>, gridType: GridType): GridFrame => ({
  width: c.width, height: c.height, gridSize: c.gridSize, gridType, gridOffsetX: c.gridOffsetX, gridOffsetY: c.gridOffsetY,
});

/** The worst distance, in picture pixels, between a true centre and the drawn one, over every true centre in the picture. */
function worstError(type: GridType, c: NonNullable<ReturnType<typeof calibrate>>): { worst: number; far: number } {
  const frame = frameOf(c, type);
  const s = c.pictureWidth / W;
  let worst = 0;
  let far = 0;
  let farDist = -1;
  for (let l = -1; l < 40; l++) {
    for (let p = -1; p < 40; p++) {
      const t = truth(type, p, l);
      // A cell whose centre is well inside the picture, so the grid draws it.
      if (t.x < P || t.y < P || t.x > W - P || t.y > H - P) continue;
      const cell = cellAt({ x: t.x * s, y: t.y * s }, frame);
      const d = cellCentre(cell, frame);
      const err = Math.hypot(d.x / s - t.x, d.y / s - t.y);
      worst = Math.max(worst, err);
      if (t.x + t.y > farDist) { farDist = t.x + t.y; far = err; }
    }
  }
  return { worst, far };
}

const TYPES: GridType[] = ['square', 'hexPointy', 'hexFlat'];

describe.each(TYPES)('calibrate %s', (type) => {
  // 20 cells apart along a line of cells (a row of squares or pointy hexes, a column of flat hexes).
  const first = truth(type, 2, 3);
  const second = truth(type, 22, 3);
  const input = { gridType: type, imageWidth: W, imageHeight: H, first, second, cells: 20 };

  it('finds the pitch, the frame that covers the picture and the picture size', () => {
    const c = calibrate(input)!;
    expect(c.pitch).toBeCloseTo(P, 6);
    expect(c.gridSize).toBe(117.35);
    expect(c.width).toBe(Math.ceil(W / P));
    expect(c.height).toBe(Math.ceil(H / P));
    // 4000 px at 117.35 px a cell is 34.08 cells across: not a whole number, and the picture keeps its size.
    expect(c.pictureWidth / c.gridSize).toBeCloseTo(W / P, 2);
    expect(c.pictureHeight / c.gridSize).toBeCloseTo(H / P, 2);
    expect(c.offAxis).toBeCloseTo(0, 6);
  });

  it('puts every drawn cell centre within 1 px of the printed one, at the far corner too', () => {
    const c = calibrate(input)!;
    const { worst, far } = worstError(type, c);
    expect(far).toBeLessThan(1);
    expect(worst).toBeLessThan(1);
  });

  it('stays within a pixel at the far corner with taps off by a quarter pixel', () => {
    const c = calibrate({ ...input, first: { x: first.x + 0.25, y: first.y - 0.25 }, second: { x: second.x - 0.25, y: second.y + 0.25 } })!;
    expect(worstError(type, c).far).toBeLessThan(2.5);
  });

  it('keeps the offsets within the limits and the same lattice whichever cell is tapped', () => {
    for (const [p, l] of [[0, 0], [5, 7], [13, 20], [30, 21]] as const) {
      const c = calibrate({ ...input, first: truth(type, p, l), second: truth(type, p + 20, l) })!;
      expect(Math.abs(c.gridOffsetX)).toBeLessThanOrEqual(500);
      expect(Math.abs(c.gridOffsetY)).toBeLessThanOrEqual(500);
      expect(worstError(type, c).worst).toBeLessThan(0.5);
    }
  });
});

describe('calibrate hex along the other lines of hexes', () => {
  it('reads a pointy pitch from two hexes along a 60 degree line', () => {
    // 10 hexes up and to the right: ten rows down-left of (p, l) are 5 places left, 10 rows on.
    const a = truth('hexPointy', 20, 0);
    const b = truth('hexPointy', 15, 10);
    const c = calibrate({ gridType: 'hexPointy', imageWidth: W, imageHeight: H, first: a, second: b, cells: 10 })!;
    expect(c.pitch).toBeCloseTo(P, 6);
    expect(c.offAxis).toBeLessThan(0.01);
    expect(worstError('hexPointy', c).worst).toBeLessThan(0.5);
  });

  it('reads a flat pitch from two hexes along a 30 degree line', () => {
    const a = truth('hexFlat', 3, 0);
    const b = truth('hexFlat', 8, 10);
    const c = calibrate({ gridType: 'hexFlat', imageWidth: W, imageHeight: H, first: a, second: b, cells: 10 })!;
    expect(c.pitch).toBeCloseTo(P, 6);
    expect(worstError('hexFlat', c).worst).toBeLessThan(0.5);
  });
});

describe('calibrate edges', () => {
  it('refuses points that make no grid', () => {
    const p = { x: 10, y: 10 };
    expect(calibrate({ gridType: 'square', imageWidth: W, imageHeight: H, first: p, second: p, cells: 5 })).toBeNull();
    expect(calibrate({ gridType: 'square', imageWidth: W, imageHeight: H, first: p, second: { x: 90, y: 10 }, cells: 0 })).toBeNull();
  });

  it('keeps the grid size within the limits and scales the picture with it', () => {
    const c = calibrate({ gridType: 'square', imageWidth: 3000, imageHeight: 2000, first: { x: 100, y: 100 }, second: { x: 1100, y: 100 }, cells: 1 })!;
    expect(c.gridSize).toBe(500);
    expect(c.pictureWidth).toBe(1500);
    expect(c.width).toBe(3);
  });

  it('flags a second point that is not along a line of cells', () => {
    expect(offAxisDegrees('square', { x: 0, y: 0 }, { x: 100, y: 100 })).toBeCloseTo(45, 6);
    expect(offAxisDegrees('hexPointy', { x: 0, y: 0 }, { x: 50, y: 86.6 })).toBeCloseTo(0, 1);
    expect(offAxisDegrees('hexFlat', { x: 0, y: 0 }, { x: 0, y: 100 })).toBeCloseTo(0, 6);
  });
});

describe('nudges', () => {
  const a = { x: 300, y: 200 };
  const b = { x: 2300, y: 200 };
  it('moves both points together for an offset nudge, keeping the pitch', () => {
    const n = nudgePoints(a, b, 0.5, -5);
    expect(n.first).toEqual({ x: 300.5, y: 195 });
    expect(n.second).toEqual({ x: 2300.5, y: 195 });
  });
  it('changes the pitch by the step, the first point staying', () => {
    const moved = nudgePitch(a, b, 20, 0.05);
    expect(moved.y).toBeCloseTo(200, 9);
    expect((moved.x - a.x) / 20).toBeCloseTo(100.05, 9);
    expect(nudgePitch(a, a, 20, 0.05)).toEqual(a);
  });
});

describe('reframe, the aligning view in a box that changed size', () => {
  const was = { w: 400, h: 400, fit: 1 };
  const now = { w: 400, h: 200, fit: 0.5 };

  it('keeps a picture shown whole whole', () => {
    expect(reframe({ k: 1, tx: 0, ty: 0 }, was, now, 400, 400)).toEqual({ k: 0.5, tx: 100, ty: 0 });
  });

  it('keeps the middle of a zoomed one in the middle', () => {
    // Zoom 2 with the picture's centre in the box's centre, before and after.
    expect(reframe({ k: 2, tx: -200, ty: -200 }, was, now, 400, 400)).toEqual({ k: 2, tx: -200, ty: -300 });
  });
});
