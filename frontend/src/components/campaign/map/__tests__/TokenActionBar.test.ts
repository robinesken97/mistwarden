import { describe, it, expect } from 'vitest';
import { barPlace } from '../TokenActionBar';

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
});
