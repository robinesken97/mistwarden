/**
 * A token's size follows feet (utils/tokenSize.ts): a creature's footprint
 * divided by the map's feet per square is its size in squares, and a token on
 * a 5 ft map is exactly what it was.
 */

import { SIZE_MAP } from '../../services/creatureSeed';
import { TokenSizeSchema } from '../../validators/tokens';
import { isOnSnapStep, rescaleTokenAround, snapStepOf, snapTokenPositions } from '../mapTokens';
import { cellsForFeet, rescaleTokenSize, sizeOnMap, SIZE_FEET } from '../tokenSize';
import type { GridFrame } from '../tokenCentre';

const map: GridFrame = { width: 10, height: 10, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 };
const squaresOf = (name: string, feetPerSquare: number) => sizeOnMap(SIZE_MAP[name], feetPerSquare).width;

describe('size from feet', () => {
  it('gives the squares of a 5 ft map the old whole sizes, and Tiny half a square', () => {
    expect(['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'].map((n) => squaresOf(n, 5))).toEqual([0.5, 1, 1, 2, 3, 4]);
    expect(SIZE_MAP.Tiny).toEqual({ width: 0.5, height: 0.5 });
    expect(Object.keys(SIZE_MAP)).toEqual(Object.keys(SIZE_FEET));
  });

  it('divides the footprint by the feet per square: Large is one square on a 10 ft map', () => {
    expect(['Tiny', 'Medium', 'Large', 'Huge', 'Gargantuan'].map((n) => squaresOf(n, 10))).toEqual([0.25, 0.5, 1, 1.5, 2]);
  });

  it('rounds to quarters on a 15 ft map and stays inside the schema on a 1 ft map', () => {
    expect(squaresOf('Medium', 15)).toBe(0.25);
    expect(squaresOf('Huge', 15)).toBe(1);
    expect(squaresOf('Gargantuan', 1)).toBe(10);
    expect(cellsForFeet(2.5, 100)).toBe(0.25);
    expect(TokenSizeSchema.safeParse({ width: squaresOf('Gargantuan', 1), height: squaresOf('Medium', 15) }).success).toBe(true);
  });

  it('keeps the footprint in feet when a map\'s scale changes, and leaves a 5 ft map alone', () => {
    expect(rescaleTokenSize({ width: 2, height: 2 }, 5, 10)).toEqual({ width: 1, height: 1 });
    expect(rescaleTokenSize({ width: 1, height: 1 }, 5, 10)).toEqual({ width: 0.5, height: 0.5 });
    expect(rescaleTokenSize({ width: 3, height: 3 }, 5, 5)).toEqual({ width: 3, height: 3 });
  });

  it('rescales a token around its centre and keeps it on the map', () => {
    const t = { id: 'a', position: { x: 4, y: 4 }, size: { width: 2, height: 2 } };
    expect(rescaleTokenAround(t, 5, 10, map)).toMatchObject({ size: { width: 1, height: 1 }, position: { x: 4.5, y: 4.5 } });
    expect(rescaleTokenAround({ ...t, position: { x: 8, y: 8 }, size: { width: 2, height: 2 } }, 5, 2.5, map).position).toEqual({ x: 6, y: 6 });
  });
});

describe('token size schema', () => {
  it('accepts fractional sizes in quarters and every whole size stored before', () => {
    for (const side of [0.25, 0.5, 1, 2, 4, 10]) expect(TokenSizeSchema.safeParse({ width: side, height: side }).success).toBe(true);
  });
  it('refuses below a quarter, above ten, and between quarters', () => {
    for (const side of [0, 0.2, 0.3, 10.25, -1]) expect(TokenSizeSchema.safeParse({ width: side, height: 1 }).success).toBe(false);
  });
});

describe('Tiny snapping', () => {
  const tiny = { width: 0.5, height: 0.5 };
  it('snaps a token under a square to half squares, so four stand in one square, and the rest to whole squares', () => {
    expect(snapStepOf(tiny)).toBe(0.5);
    expect(snapStepOf({ width: 1, height: 1 })).toBe(1);
    expect(snapStepOf({ width: 2, height: 2 })).toBe(1);
    expect(isOnSnapStep({ x: 3.5, y: 2 }, tiny)).toBe(true);
    expect(isOnSnapStep({ x: 3.25, y: 2 }, tiny)).toBe(false);
    expect(isOnSnapStep({ x: 3.5, y: 2 }, { width: 1, height: 1 })).toBe(false);
  });
  it('puts four Tiny tokens on four different spots of one square when snapping is turned on', () => {
    const tokens = [
      { id: 'a', position: { x: 3.1, y: 2.1 }, size: tiny },
      { id: 'b', position: { x: 3.6, y: 2.1 }, size: tiny },
      { id: 'c', position: { x: 3.1, y: 2.6 }, size: tiny },
      { id: 'd', position: { x: 3.6, y: 2.6 }, size: tiny },
      { id: 'e', position: { x: 5.4, y: 1.6 }, size: { width: 1, height: 1 } },
    ];
    expect(snapTokenPositions(tokens, map).map((t) => t.position)).toEqual([
      { x: 3, y: 2 }, { x: 3.5, y: 2 }, { x: 3, y: 2.5 }, { x: 3.5, y: 2.5 }, { x: 5, y: 2 },
    ]);
  });
  it('lets a player\'s Tiny token stand on a half square of a map whose tokens snap, and a whole-square one not', () => {
    // The route's and the socket's rule: off the step is refused unless mayPlaceFreely.
    expect(isOnSnapStep({ x: 4.5, y: 4 }, tiny)).toBe(true);
    expect(isOnSnapStep({ x: 4.5, y: 4 }, { width: 1, height: 1 })).toBe(false);
  });
});
