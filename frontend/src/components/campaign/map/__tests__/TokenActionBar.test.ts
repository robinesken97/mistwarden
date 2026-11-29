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
});
