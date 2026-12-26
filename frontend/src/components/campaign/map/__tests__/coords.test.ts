/**
 * Map coordinate conversion tests.
 *
 * The map runs two Y conventions on purpose — bottom-left for token grid
 * coords (the tabletop convention, and what's persisted), top-left for canvas
 * pixels and fog rows. These tests pin the direction of every conversion, so
 * a future refactor can't silently mirror a token or a fog cell into the
 * wrong row. That failure mode is easy to write and hard to see.
 */

import { describe, it, expect } from 'vitest';
import {
  flipGridY,
  gridYToTopPx,
  gridYToCentrePx,
  fogCellIndex,
  mapPxToFogCell,
  fogOrigin,
} from '../coords';
import type { FogState } from '@/types/walls';
import { tokenCentre, type GridFrame } from '@/utils/tokenCentre';
import { tokenFogCell, underPaintedFog } from '@/utils/tokenFog';

/** 20 cols × 15 rows at 50px, a common map's shape. */
const fog: FogState = {
  fogCols: 20,
  fogRows: 15,
  cellPx: 50,
  revealed: new Array(300).fill(false),
};
const MAP_HEIGHT = 15;
const GRID = 50;

describe('flipGridY', () => {
  it('is its own inverse', () => {
    for (let y = 0; y < MAP_HEIGHT; y++) {
      expect(flipGridY(flipGridY(y, MAP_HEIGHT), MAP_HEIGHT)).toBe(y);
    }
  });

  it('maps the bottom grid row to the top raster row and back', () => {
    expect(flipGridY(0, MAP_HEIGHT)).toBe(14);
    expect(flipGridY(14, MAP_HEIGHT)).toBe(0);
  });
});

describe('gridYToTopPx', () => {
  it('puts grid Y 0 at the BOTTOM of the map, not the top', () => {
    // The whole point of the bottom-left convention. A 1×1 token at grid Y 0
    // on a 15-row, 50px map has its top edge at 14*50 = 700.
    expect(gridYToTopPx(0, 1, MAP_HEIGHT, GRID)).toBe(700);
  });

  it('puts the topmost row flush against pixel 0', () => {
    expect(gridYToTopPx(14, 1, MAP_HEIGHT, GRID)).toBe(0);
  });

  it('accounts for a token taller than one cell', () => {
    // A 2-high token at grid Y 0 occupies rows 0 and 1, so its top edge is one
    // row higher than a 1×1 at the same position.
    expect(gridYToTopPx(0, 2, MAP_HEIGHT, GRID)).toBe(650);
  });
});

describe('gridYToCentrePx', () => {
  it('sits half a cell below the token top edge for a 1×1', () => {
    expect(gridYToCentrePx(0, 1, MAP_HEIGHT, GRID))
      .toBe(gridYToTopPx(0, 1, MAP_HEIGHT, GRID) + GRID / 2);
  });

  it('centres a 2×2 token on its own box', () => {
    expect(gridYToCentrePx(0, 2, MAP_HEIGHT, GRID))
      .toBe(gridYToTopPx(0, 2, MAP_HEIGHT, GRID) + GRID);
  });
});

describe('fog cell lookup', () => {
  const square: GridFrame = { width: 20, height: MAP_HEIGHT, gridSize: GRID, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
  const cellOf = (x: number, y: number, size = 1) => tokenFogCell({ position: { x, y }, size: { width: size, height: size } }, square);

  it('gives every whole-square position of sizes 1 to 4 the cell the token layer always took', () => {
    // The formula before positions could lie between squares.
    const before = (x: number, size: number) => Math.floor(x + (size - 1) / 2);
    for (let size = 1; size <= 4; size++) {
      for (let y = 0; y + size <= MAP_HEIGHT; y++) {
        for (let x = 0; x + size <= 20; x++) expect(cellOf(x, y, size)).toBe((MAP_HEIGHT - 1 - before(y, size)) * 20 + before(x, size));
      }
    }
  });

  it('counts one off the map as covered, not as in a square of another row', () => {
    for (const [x, y] of [[20, 3], [-1, 3], [3, -1], [3, MAP_HEIGHT]]) {
      expect(cellOf(x, y)).toBeNull();
      expect(underPaintedFog({ position: { x, y } }, square, () => true)).toBe(true);
    }
    expect(cellOf(19, 3)).toBe((MAP_HEIGHT - 1 - 3) * 20 + 19);
    // A hex off the frame has none either.
    const hex: GridFrame = { ...square, gridType: 'hexPointy' };
    expect(tokenFogCell({ position: { x: 25, y: 3 } }, hex)).toBeNull();
  });

  it('counts one stored without a place as covered, whatever is open', () => {
    expect(tokenFogCell({ position: null }, square)).toBeNull();
    expect(underPaintedFog({}, square, () => true)).toBe(true);
    expect(underPaintedFog({ position: { x: 3, y: 0 } }, square, (cell) => cell === (MAP_HEIGHT - 1) * 20 + 3)).toBe(false);
  });

  it('takes a token between squares by the fog cell under its centre (utils/tokenCentre.ts, shared with the server), with the grid moved too', () => {
    for (const [ox, oy] of [[0, 0], [12.5, -20]]) {
      const frame: GridFrame = { width: 20, height: 15, gridSize: GRID, gridType: 'square', gridOffsetX: ox, gridOffsetY: oy };
      const cells = { ...fog, ...fogOrigin(frame) };
      for (let size = 1; size <= 4; size++) {
        for (const x of [0.13, 3.37, 7.71, 20 - size - 0.29]) {
          for (const y of [0.21, 5.63, 9.07, 15 - size - 0.42]) {
            const token = { position: { x, y }, size: { width: size, height: size } };
            const c = tokenCentre(token, frame);
            expect(tokenFogCell(token, frame)).toBe(mapPxToFogCell(c.x, c.y, cells)?.index);
          }
        }
      }
    }
  });

  it('fogCellIndex is row-major', () => {
    expect(fogCellIndex(0, 0, fog)).toBe(0);
    expect(fogCellIndex(3, 2, fog)).toBe(43); // 2*20 + 3
    expect(fogCellIndex(19, 14, fog)).toBe(299);
  });
});

describe('mapPxToFogCell', () => {
  it('resolves a point to its containing cell', () => {
    expect(mapPxToFogCell(0, 0, fog)).toEqual({ col: 0, row: 0, index: 0 });
    expect(mapPxToFogCell(175, 125, fog)).toEqual({ col: 3, row: 2, index: 43 });
  });

  it('treats a cell boundary as the start of the next cell', () => {
    expect(mapPxToFogCell(49.9, 0, fog)?.col).toBe(0);
    expect(mapPxToFogCell(50, 0, fog)?.col).toBe(1);
  });

  it('returns null outside the map rather than a wrapped index', () => {
    // The dangerous case: a negative X would otherwise produce a valid-looking
    // index one row up.
    expect(mapPxToFogCell(-1, 100, fog)).toBeNull();
    expect(mapPxToFogCell(100, -1, fog)).toBeNull();
    expect(mapPxToFogCell(20 * 50, 100, fog)).toBeNull();
    expect(mapPxToFogCell(100, 15 * 50, fog)).toBeNull();
  });

  it('accepts the last pixel inside the map', () => {
    expect(mapPxToFogCell(999, 749, fog)).toEqual({ col: 19, row: 14, index: 299 });
  });
});
