import { describe, it, expect } from 'vitest';
import { barFits, barPlace } from '../TokenActionBar';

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
