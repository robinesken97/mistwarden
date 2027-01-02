// Added for Mistwarden on 2027-01-02.
import { nearestFreePlace } from './freePlace';
import type { GridFrame } from './tokenCentre';

const square: GridFrame = { width: 6, height: 6, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
const at = (x: number, y: number, side = 1) => ({ position: { x, y }, size: { width: side, height: side } });

describe('the nearest free place', () => {
  it('is where the creature stands while nobody stands there', () => {
    expect(nearestFreePlace(at(2, 2), [at(3, 2)], square)).toEqual({ x: 2, y: 2 });
  });
  it('is a neighbouring square, straight before diagonal', () => {
    expect(nearestFreePlace(at(2, 2), [at(2, 2), at(2, 1)], square)).toEqual({ x: 1, y: 2 });
  });
  it('leaves room for the whole of a large creature, on the map', () => {
    expect(nearestFreePlace(at(4, 4, 2), [at(4, 4)], square)).toEqual({ x: 4, y: 5 - 3 });
  });
  it('is not beyond a wall while another place is free, nor farther than asked', () => {
    expect(nearestFreePlace(at(2, 2), [at(2, 2)], square, (to) => to.x < 2 || to.y < 2)).toEqual({ x: 3, y: 2 });
    const all = [0, 1, 2, 3, 4, 5].flatMap((x) => [0, 1, 2, 3, 4].map((y) => at(x, y)));
    expect(nearestFreePlace(at(2, 2), all, square, undefined, 2)).toEqual({ x: 2, y: 2 });
    expect(nearestFreePlace(at(2, 2), all, square)).toEqual({ x: 2, y: 5 });
  });
  it('stays as it is in a closed closet, where nothing beyond a wall is wanted', () => {
    expect(nearestFreePlace(at(2, 2), [at(2, 2)], square, () => true, undefined, false)).toEqual({ x: 2, y: 2 });
    expect(nearestFreePlace(at(2, 2), [at(2, 2)], square, () => true)).not.toEqual({ x: 2, y: 2 });
  });
  it.each(['hexPointy', 'hexFlat'] as const)('is a neighbour on a %s map', (gridType) => {
    const frame = { ...square, gridType };
    const to = nearestFreePlace(at(2, 2), [at(2, 2, 2)], frame);
    expect(to).not.toEqual({ x: 2, y: 2 });
    expect(Math.abs(to.x - 2) + Math.abs(to.y - 2)).toBeLessThanOrEqual(2);
  });
});
