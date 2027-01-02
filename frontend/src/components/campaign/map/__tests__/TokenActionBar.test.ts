import { describe, it, expect } from 'vitest';
import { barAtToken, barFits, barPlace, boundsBeside, boundsUnder } from '../TokenActionBar';

describe('where the token bar stands', () => {
  const bar = { width: 200, height: 44 };
  const bounds = { width: 800, height: 600 };

  it('stands centred over the token, 8 px above it', () => {
    expect(barPlace({ x: 400, top: 300, bottom: 340 }, bar, bounds)).toEqual({ left: 300, top: 248 });
  });

  it('goes under the token when there is no room above', () => {
    expect(barPlace({ x: 400, top: 30, bottom: 70 }, bar, bounds)).toEqual({ left: 300, top: 78 });
  });

  it('stays inside the map at its left and right edges', () => {
    expect(barPlace({ x: 20, top: 300, bottom: 340 }, bar, bounds).left).toBe(8);
    expect(barPlace({ x: 790, top: 300, bottom: 340 }, bar, bounds).left).toBe(592);
  });

  it('keeps clear of what covers the left and the top of the map', () => {
    const open = { left: 100, top: 60, width: 600, height: 500 };
    expect(barPlace({ x: 120, top: 300, bottom: 340 }, bar, open).left).toBe(108);
    expect(barPlace({ x: 400, top: 100, bottom: 140 }, bar, open).top).toBe(148);
  });

  it('stays under what covers the top, over a token that lies under it too', () => {
    expect(barPlace({ x: 400, top: 20, bottom: 60 }, bar, { top: 130, width: 800, height: 600 }).top).toBe(138);
  });

  it('goes under the notices only where it would reach below them', () => {
    const notices = { left: 408, foot: 130 };
    const place = (x: number) => { const at = { x, top: 110, bottom: 150 }; return barPlace(at, bar, boundsUnder(notices, at, bar, { ...bounds, top: 40 })); };
    expect(place(300)).toEqual({ left: 200, top: 58 });
    expect(place(301)).toEqual({ left: 201, top: 158 });
    expect(boundsUnder(undefined, { x: 700, top: 110, bottom: 150 }, bar, bounds)).toBe(bounds);
  });

  it('stands over what covers the foot of the map, the token under it or not', () => {
    expect(barPlace({ x: 400, top: 500, bottom: 540 }, bar, { width: 800, height: 260 }).top).toBe(208);
  });

  it('does not stand at all where the free map is narrower than the bar', () => {
    expect(barFits(200, { left: 100, width: 320, height: 500 })).toBe(true);
    expect(barFits(200, { left: 400, width: 392, height: 500 })).toBe(false);
    // Cards from the top and a sheet from the foot can leave no height for it.
    expect(barFits(200, { top: 130, width: 390, height: 136 }, 54)).toBe(false);
  });
});

describe('the bar beside the token card', () => {
  const bar = { width: 200, height: 44 };
  const bounds = { width: 800, height: 600 };
  const card = { left: 8, top: 200, right: 400, bottom: 592 };

  it('stands right of the card where it would lie on it', () => {
    const at = { x: 300, top: 400, bottom: 440 };
    expect(barPlace(at, bar, boundsBeside(card, at, bar, bounds)).left).toBe(408);
  });

  it('stays over its token clear of the card, and without one', () => {
    const above = { x: 300, top: 190, bottom: 230 };
    expect(boundsBeside(card, above, bar, bounds)).toBe(bounds);
    expect(boundsBeside(null, above, bar, bounds)).toBe(bounds);
  });

  it('has no room where the card takes the map', () => {
    const at = { x: 300, top: 400, bottom: 440 };
    expect(barFits(bar.width, boundsBeside({ ...card, right: 640 }, at, bar, bounds), bar.height)).toBe(false);
  });

  it('is gone where its token lies under the block, and stays for one half under the rail', () => {
    expect(barAtToken(700, 300, 200)).toBe(false);
    expect(barAtToken(200, 300, 200)).toBe(false);
    expect(barAtToken(540, 300, 200)).toBe(true);
  });
});
