// Added for Mistwarden on 2026-11-27.
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { assertPlaceable, calibrate, type CalibrationInput, cellAtPixel, cellFromTop, fogCellsInRect, gridForPicture, topRowOf, sizeOnMap } from '../src/coords.ts';
import { pictureInfo } from '../src/image.ts';
import { gridPng } from './png.ts';

describe('token cells (bottom-left origin)', () => {
  it('turns a top-left square into the bottom-left cell the server stores', () => {
    // 10 rows high: the top row is y 9 for a 1-square token, y 8 for a 2-square one.
    expect(cellFromTop(3, 0, 1, 10)).toEqual({ x: 3, y: 9 });
    expect(cellFromTop(3, 0, 2, 10)).toEqual({ x: 3, y: 8 });
    expect(cellFromTop(0, 9, 1, 10)).toEqual({ x: 0, y: 0 });
  });

  it('gives back the top row, the inverse of cellFromTop', () => {
    for (const size of [1, 2, 3]) {
      for (let row = 0; row + size <= 10; row++) expect(topRowOf(cellFromTop(0, row, size, 10).y, size, 10)).toBe(row);
    }
  });

  it('finds the cell under a map pixel', () => {
    const map = { width: 20, height: 10, gridSize: 50 };
    expect(cellAtPixel(0, 0, map)).toEqual({ x: 0, y: 9 });
    expect(cellAtPixel(999, 499, map)).toEqual({ x: 19, y: 0 });
    expect(cellAtPixel(125, 260, map)).toEqual({ x: 2, y: 4 });
  });

  it('moves the squares by the grid offset, within half a square of the corner', () => {
    const map = { width: 20, height: 10, gridSize: 50, gridOffsetX: 10, gridOffsetY: 40 };
    // Lines at x 10, 60, ... and y -10, 40, ...
    expect(cellAtPixel(9, 39, map)).toEqual({ x: -1, y: 9 });
    expect(cellAtPixel(10, 40, map)).toEqual({ x: 0, y: 8 });
  });

  it('refuses a hex map rather than name the wrong hex', () => {
    expect(() => cellFromTop(3, 0, 1, 10, { gridType: 'hexPointy' })).toThrow(/hex grid/);
    expect(() => cellAtPixel(10, 10, { width: 10, height: 10, gridSize: 50, gridType: 'hexFlat' })).toThrow(/hex grid/);
  });
});

describe('a token position between squares', () => {
  it('is taken on a square map whose tokens do not snap, and refused where they snap or on hexes', () => {
    expect(() => assertPlaceable({ snapTokens: false }, { x: 2.5, y: 1.25 })).not.toThrow();
    expect(() => assertPlaceable({}, { x: 2.5, y: 1 })).toThrow(RangeError);
    expect(() => assertPlaceable({ snapTokens: true }, { x: 2, y: 1.5 })).toThrow(RangeError);
    expect(() => assertPlaceable({ gridType: 'hexPointy', snapTokens: false }, { x: 2.5, y: 1 })).toThrow(RangeError);
    expect(() => assertPlaceable({ snapTokens: true }, { x: 2, y: 1 })).not.toThrow();
  });

  it('keeps a fraction through the top-left origin', () => {
    expect(cellFromTop(2.5, 1.25, 1, 10)).toEqual({ x: 2.5, y: 7.75 });
  });
});

describe('grid from the original picture', () => {
  it('counts squares from source pixels per square', () => {
    expect(gridForPicture(3000, 2000, { gridPx: 100 })).toEqual({ width: 30, height: 20, gridSize: 100, exact: true });
  });

  it('derives the square size from squares across', () => {
    expect(gridForPicture(5000, 2500, { squaresAcross: 50 })).toEqual({ width: 50, height: 25, gridSize: 100, exact: true });
  });

  it('says when the picture does not divide evenly', () => {
    expect(gridForPicture(1030, 700, { gridPx: 70 }).exact).toBe(false);
  });

  it('refuses sizes the server refuses', () => {
    expect(() => gridForPicture(1000, 1000, { gridPx: 5 })).toThrow(/10 to 500/);
    expect(() => gridForPicture(60000, 100, { gridPx: 100 })).toThrow(/600 squares wide/);
    expect(() => gridForPicture(1000, 1000, {})).toThrow(/gridPx/);
  });
});

describe('fog cells in a pixel rectangle (top-left origin, row-major)', () => {
  const map = { width: 4, height: 3, gridSize: 10 };

  it('covers every square the rectangle touches', () => {
    expect(fogCellsInRect(map, { x: 5, y: 5, width: 10, height: 10 })).toEqual([0, 1, 4, 5]);
  });

  it('keeps an exact square to itself', () => {
    expect(fogCellsInRect(map, { x: 10, y: 10, width: 10, height: 10 })).toEqual([5]);
  });

  it('clips to the map and ignores rectangles off it', () => {
    expect(fogCellsInRect(map, { x: -50, y: 25, width: 1000, height: 1000 })).toEqual([8, 9, 10, 11]);
    expect(fogCellsInRect(map, { x: 40, y: 0, width: 10, height: 10 })).toEqual([]);
  });

  it('starts the fog squares at the grid offset', () => {
    const moved = { ...map, gridOffsetX: 3, gridOffsetY: 0 };
    // Columns from x 3: 3-13 is column 0 (and 0-3 with it, the edge square reaching the edge).
    expect(fogCellsInRect(moved, { x: 13, y: 0, width: 10, height: 10 })).toEqual([1]);
    expect(fogCellsInRect(moved, { x: 0, y: 0, width: 2, height: 2 })).toEqual([0]);
  });
});

describe('picture header', () => {
  it('reads a PNG size', () => {
    expect(pictureInfo(gridPng(123, 45))).toEqual({ mime: 'image/png', width: 123, height: 45 });
  });

  it('refuses what is not a picture', () => {
    expect(() => pictureInfo(Buffer.from('hello world, not a picture at all'))).toThrow(/Not a PNG/);
  });
});

describe('sizeOnMap', () => {
  it('turns sizes kept at 5 ft per square into the squares of the map: footprint in feet over feet per square', () => {
    const at = (squares: number, feet: number) => sizeOnMap({ width: squares, height: squares }, feet).width;
    expect([0.5, 1, 2, 3, 4].map((s) => at(s, 5))).toEqual([0.5, 1, 2, 3, 4]);
    expect([0.5, 1, 2, 3, 4].map((s) => at(s, 10))).toEqual([0.25, 0.5, 1, 1.5, 2]);
    expect(at(1, 15)).toBe(0.25);
    expect(at(4, 1)).toBe(10);
  });
});

describe('grid calibration, the same numbers as the app', () => {
  // A variable, so this package's type-check does not follow into the frontend.
  const APP = fileURLToPath(new URL('../../frontend/src/utils/gridCalibration.ts', import.meta.url));
  const picture = { imageWidth: 4000, imageHeight: 3000 };
  const cases: Array<Omit<CalibrationInput, 'imageWidth' | 'imageHeight' | 'gridType'>> = [
    // Along a row, a column and a diagonal; first cell in an odd row or column, or in the picture's corner.
    { first: { x: 82.075, y: 70.375 }, second: { x: 1020.875, y: 70.375 }, cells: 8 },
    { first: { x: 140.7, y: 172.0 }, second: { x: 140.7, y: 985.0 }, cells: 8 },
    { first: { x: 300, y: 260 }, second: { x: 535.1, y: 667.3 }, cells: 4 },
    { first: { x: 667, y: 300 }, second: { x: 260, y: 535 }, cells: 4 },
    { first: { x: 1, y: 2 }, second: { x: 701.3, y: 9 }, cells: 11 },
    // A pitch below and above what a map takes.
    { first: { x: 10, y: 10 }, second: { x: 30, y: 10 }, cells: 4 },
    { first: { x: 10, y: 10 }, second: { x: 1900, y: 10 }, cells: 2 },
    // No line at all.
    { first: { x: 10, y: 10 }, second: { x: 10, y: 10 }, cells: 3 },
  ];

  it.each(['square', 'hexPointy', 'hexFlat'] as const)('on a %s grid', async (gridType) => {
    const app = (await import(APP)) as { calibrate: typeof calibrate };
    for (const line of cases) {
      const input = { gridType, ...picture, ...line };
      expect(calibrate(input)).toEqual(app.calibrate(input));
    }
  });
});
