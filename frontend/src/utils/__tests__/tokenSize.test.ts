import { describe, expect, it } from 'vitest';
import { cellsForFeet, sizeOnMap, toQuarter } from '../tokenSize';
import { snapStepOf, snapToStep } from '../tokenCopy';
import { carriedSquare } from '@/components/campaign/map/tokenHold';

const at = (squaresAt5ft: number, feetPerSquare: number) => sizeOnMap({ width: squaresAt5ft, height: squaresAt5ft }, feetPerSquare).width;

describe('size from feet', () => {
  it('leaves a 5 ft map as it was and gives Tiny half a square', () => {
    expect([0.5, 1, 2, 3, 4].map((s) => at(s, 5))).toEqual([0.5, 1, 2, 3, 4]);
    expect(sizeOnMap({ width: 2, height: 2 })).toEqual({ width: 2, height: 2 });
  });
  it('divides the footprint by the feet per square: Large is one square on a 10 ft map', () => {
    expect([0.5, 1, 2, 3, 4].map((s) => at(s, 10))).toEqual([0.25, 0.5, 1, 1.5, 2]);
  });
  it('rounds to quarters and stays within 0.25 to 10', () => {
    expect(at(1, 15)).toBe(0.25);
    expect(at(3, 15)).toBe(1);
    expect(at(4, 1)).toBe(10);
    expect(cellsForFeet(2.5, 100)).toBe(0.25);
    expect(toQuarter(0.3)).toBe(0.25);
    expect(toQuarter(1.4)).toBe(1.5);
    expect(toQuarter(11)).toBe(10);
  });
});

describe('Tiny snapping', () => {
  it('snaps a token under a square to half squares and every other to whole squares', () => {
    expect(snapStepOf({ width: 0.5, height: 0.5 })).toBe(0.5);
    expect(snapStepOf({ width: 0.25, height: 0.25 })).toBe(0.5);
    expect(snapStepOf({ width: 1, height: 1 })).toBe(1);
    expect(snapStepOf({ width: 3, height: 3 })).toBe(1);
    expect(snapToStep(3.26, 0.5)).toBe(3.5);
    expect(snapToStep(9.9, 0.5, 9.5)).toBe(9.5);
  });
  it('four Tiny tokens fit in one square: four pointer quarters give four distinct spots', () => {
    const map = { width: 10, height: 8 };
    const tiny = { width: 0.5, height: 0.5 };
    const spots = [[3.1, 2.1], [3.9, 2.1], [3.1, 2.9], [3.9, 2.9]].map(([x, y]) =>
      carriedSquare({ square: { x: 3, y: 2 }, offset: { x: 0, y: 0 }, free: { point: { x: x - 0.25, y: y - 0.25 }, offset: { x: 0, y: 0 }, step: 0.5 } }, tiny, map));
    expect(new Set(spots.map((p) => `${p.x},${p.y}`)).size).toBe(4);
  });
});
