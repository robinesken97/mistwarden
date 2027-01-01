// Added for Mistwarden on 2027-01-01.
import { emptyParts } from '../exploredParts';
import { squareOrigin } from '../tokenCentre';
import { DEFAULT_WEATHER, fogSquareOf, readWeather, shelterInside, shelterRaster, shelteredCells, weatherNamed, weatherOfOldSettings } from '../weather';

const RASTER = shelterRaster({ width: 10, height: 10, gridSize: 50, gridOffsetX: 0, gridOffsetY: 0 });
/** The cells of a list as the raster of bits. */
const bits = (...cells: [col: number, row: number][]) => {
  const parts = emptyParts(RASTER);
  for (const [col, row] of cells) parts[(row * RASTER.cols + col) >> 3] |= 1 << ((row * RASTER.cols + col) & 7);
  return parts;
};
const EVERY = emptyParts(RASTER).fill(255);

describe('the weather of a scene', () => {
  it('reads nothing and something unusable as none', () => {
    expect(readWeather(null)).toEqual(DEFAULT_WEATHER);
    expect(readWeather({ kind: 'lava' })).toEqual(DEFAULT_WEATHER);
  });
  it('keeps wind, direction and density when only the kind is named, and none keeps them too', () => {
    const stored = { kind: 'snow', wind: 1, direction: 45, density: 0.2 };
    expect(weatherNamed(stored, 'rain')).toEqual({ ...stored, kind: 'rain' });
    expect(weatherNamed(stored, null)).toEqual({ ...stored, kind: 'none' });
  });
  it('reads an old campaign\'s effect, and nothing without one', () => {
    expect(weatherOfOldSettings({ atmosphereEffect: 'rain' })).toMatchObject({ kind: 'rain' });
    expect(weatherOfOldSettings({ atmosphereEffect: 'wind' })).toMatchObject({ kind: 'leaves', wind: 1, direction: 90 });
    expect(weatherOfOldSettings({ atmosphereEffect: null })).toBeUndefined();
    expect(weatherOfOldSettings(undefined)).toBeUndefined();
  });
});

describe('the sheltered ground inside what a player sees', () => {
  const box = { id: 'inn', x: 60, y: 60, width: 100, height: 100 };
  it('is the whole box when every cell is seen', () => {
    expect(shelterInside([box], shelteredCells([box], RASTER), RASTER)).toEqual([{ x: 60, y: 60, width: 100, height: 100 }]);
  });
  it('ends at the last seen cell, and is nothing where none is seen', () => {
    // Cells are 25 px: columns 2 and 3 end at 100, whether the box ends there or goes on.
    const left = shelteredCells([box], RASTER, (col) => col < 4);
    expect(shelterInside([box], left, RASTER)).toEqual([{ x: 60, y: 60, width: 40, height: 100 }]);
    expect(shelterInside([{ ...box, width: 400 }], left, RASTER)).toEqual([{ x: 60, y: 60, width: 40, height: 100 }]);
    expect(shelterInside([box], bits([0, 0], [15, 15]), RASTER)).toEqual([]);
  });
  it('does not tell in which order, or as how many boxes, the same ground was drawn', () => {
    const left = { id: 'a', x: 50, y: 50, width: 50, height: 50 };
    const right = { id: 'b', x: 100, y: 50, width: 50, height: 50 };
    const one = { id: 'c', x: 50, y: 50, width: 100, height: 50 };
    const cells = shelteredCells([one], RASTER);
    const whole = [{ x: 50, y: 50, width: 100, height: 50 }];
    for (const boxes of [[left, right], [right, left], [one]]) expect(shelterInside(boxes, cells, RASTER)).toEqual(whole);
  });
  it.each([0, 20, -20, 25, 70])('has each cell in one square of the fog and all of the map in cells, the grid offset by %i', (gridOffsetX) => {
    const map = { width: 10, height: 10, gridSize: 50, gridOffsetX, gridOffsetY: 0 };
    const raster = shelterRaster(map);
    expect(raster.x).toBeLessThanOrEqual(0);
    expect(raster.x + raster.cols * raster.size).toBeGreaterThanOrEqual(500);
    const from = squareOrigin(map).x;
    for (let col = 0; col < raster.cols; col++) {
      const square = fogSquareOf(map, raster)(col, 0);
      const [left, right] = [raster.x + col * raster.size, raster.x + (col + 1) * raster.size];
      // The first and the last square also hold what lies past them.
      if (square > 0) expect(left).toBeGreaterThanOrEqual(from + square * 50);
      if (square < 9) expect(right).toBeLessThanOrEqual(from + (square + 1) * 50);
    }
  });
  it('leaves out what lies off the map', () => {
    expect(shelteredCells([{ x: -40, y: -40, width: 50, height: 50 }], RASTER)).toEqual(bits([0, 0]));
  });
  it('joins overlapping boxes into the ground they cover together, off the squares too', () => {
    const boxes = [{ x: 10, y: 10, width: 100, height: 40 }, { x: 60, y: 30, width: 100, height: 60 }];
    expect(shelterInside(boxes, EVERY, RASTER)).toEqual([
      { x: 10, y: 10, width: 100, height: 20 }, { x: 10, y: 30, width: 150, height: 20 }, { x: 60, y: 50, width: 100, height: 40 },
    ]);
  });
  it('works out the largest map with the most boxes without holding up the server', () => {
    const raster = shelterRaster({ width: 500, height: 500, gridSize: 50, gridOffsetX: 0, gridOffsetY: 0 });
    const boxes = Array.from({ length: 100 }, (_, i) => ({ x: i * 37, y: i * 41, width: 15_000, height: 15_000 }));
    // About 10 ms; it was seconds while every cell asked every box. Processor time, so a machine busy with other tests does
    // not count, and the quickest of three: the process's other threads (compiling, clearing memory) are in it as well.
    const tries: number[] = [];
    while (tries.length < 3 && !(Math.min(...tries) < 500)) {
      const start = process.cpuUsage();
      expect(shelterInside(boxes, shelteredCells(boxes, raster), raster).length).toBeGreaterThan(0);
      const { user, system } = process.cpuUsage(start);
      tries.push((user + system) / 1000);
    }
    expect(Math.min(...tries)).toBeLessThan(500);
  });
});
