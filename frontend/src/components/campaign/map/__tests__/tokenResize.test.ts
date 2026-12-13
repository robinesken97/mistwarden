import { describe, expect, it } from 'vitest';
import { resizeUpdate, snappedSize } from '../tokenResize';

const map = { width: 20, height: 10 };
const at = (x: number, y: number, cells = 1, mountedOn: string | null = null) => ({ position: { x, y }, size: { width: cells, height: cells }, mountedOn });

describe('resizeUpdate', () => {
  it('keeps the top-left corner: the position comes down as the token grows', () => {
    expect(resizeUpdate(at(4, 6), 2, map)).toEqual({ size: { width: 2, height: 2 }, position: { x: 4, y: 5 } });
    expect(resizeUpdate(at(4, 5, 2), 4, map)).toEqual({ size: { width: 4, height: 4 }, position: { x: 4, y: 3 } });
    expect(resizeUpdate(at(4, 3, 4), 1, map)).toEqual({ size: { width: 1, height: 1 }, position: { x: 4, y: 6 } });
  });

  it('keeps a free position’s fraction', () => {
    expect(resizeUpdate(at(4.5, 6.25), 2, map)).toEqual({ size: { width: 2, height: 2 }, position: { x: 4.5, y: 5.25 } });
  });

  it('keeps the token on the map at the bottom and right edges', () => {
    expect(resizeUpdate(at(19, 0), 3, map)).toEqual({ size: { width: 3, height: 3 }, position: { x: 17, y: 0 } });
  });

  it('sends the size alone when the position stays, for a rider, and on a hex map', () => {
    expect(resizeUpdate(at(4, 9), 1, map)).toBeNull();
    expect(resizeUpdate(at(4, 0), 2, map)).toEqual({ size: { width: 2, height: 2 } });
    expect(resizeUpdate(at(4, 6, 1, 'horse'), 2, map)).toEqual({ size: { width: 2, height: 2 } });
    expect(resizeUpdate(at(4, 6), 2, { ...map, gridType: 'hexPointy', gridSize: 50 })).toEqual({ size: { width: 2, height: 2 } });
  });
});

describe('a token under a square', () => {
  it('grows from Tiny to a whole square onto the whole-square grid, and from Small to Tiny onto the half squares', () => {
    expect(resizeUpdate(at(4.5, 6, 0.5), 1, map)).toEqual({ size: { width: 1, height: 1 }, position: { x: 5, y: 6 } });
    expect(resizeUpdate(at(4, 6), 0.5, map)).toEqual({ size: { width: 0.5, height: 0.5 }, position: { x: 4, y: 6.5 } });
  });
  it('keeps a free position on a map whose tokens do not snap', () => {
    expect(resizeUpdate(at(4.5, 6, 0.5), 1, { ...map, snapTokens: false })).toEqual({ size: { width: 1, height: 1 }, position: { x: 4.5, y: 5.5 } });
  });
  it('goes in halves under a square, so a tap on a Tiny token\'s handle does not grow it', () => {
    expect(snappedSize(0.5, 3, 0, 50)).toBe(0.5);
    expect(snappedSize(1, -30, 0, 50)).toBe(0.5);
    expect(snappedSize(0.5, 30, 0, 50)).toBe(1);
  });
});

describe('snappedSize', () => {
  it('snaps to whole squares along the axis the handle moved furthest, down to a half square (Tiny) and up to 4', () => {
    expect(snappedSize(1, 30, 10, 50)).toBe(2);
    expect(snappedSize(1, 10, 120, 50)).toBe(3);
    expect(snappedSize(2, -20, -60, 50)).toBe(1);
    expect(snappedSize(3, 400, 0, 50)).toBe(4);
    expect(snappedSize(1, -400, 0, 50)).toBe(0.5);
    expect(snappedSize(2, 10, 0, 50)).toBe(2);
  });
});
