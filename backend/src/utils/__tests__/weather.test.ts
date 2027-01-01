// Added for Mistwarden on 2027-01-01.
import { DEFAULT_WEATHER, readWeather, shelterInside, shelterRaster, shelteredCells, weatherNamed, weatherOfOldSettings } from '../weather';

const RASTER = shelterRaster({ width: 10, height: 10, gridSize: 50 });
const cell = (col: number, row: number) => row * RASTER.cols + col;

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
    const left = shelteredCells([box], RASTER).filter((c) => c % RASTER.cols < 4);
    expect(shelterInside([box], left, RASTER)).toEqual([{ x: 60, y: 60, width: 40, height: 100 }]);
    expect(shelterInside([{ ...box, width: 400 }], left, RASTER)).toEqual([{ x: 60, y: 60, width: 40, height: 100 }]);
    expect(shelterInside([box], [cell(0, 0), cell(15, 15)], RASTER)).toEqual([]);
  });
  it('does not tell in which order, or as how many boxes, the same ground was drawn', () => {
    const left = { id: 'a', x: 50, y: 50, width: 50, height: 50 };
    const right = { id: 'b', x: 100, y: 50, width: 50, height: 50 };
    const one = { id: 'c', x: 50, y: 50, width: 100, height: 50 };
    const cells = shelteredCells([one], RASTER);
    const whole = [{ x: 50, y: 50, width: 100, height: 50 }];
    for (const boxes of [[left, right], [right, left], [one]]) expect(shelterInside(boxes, cells, RASTER)).toEqual(whole);
  });
  it('leaves out what lies off the map', () => {
    expect(shelteredCells([{ x: -40, y: -40, width: 50, height: 50 }], RASTER)).toEqual([cell(0, 0)]);
  });
});
