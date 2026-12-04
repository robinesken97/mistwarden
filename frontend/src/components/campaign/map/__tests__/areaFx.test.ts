/**
 * The numbers behind the spell areas' effects: the same area id gives the
 * same noise, body and particles on every screen and reload, the still
 * picture is the same each time it is made, and the time budget steps the
 * effects down, and back up, as it should.
 */

import { describe, it, expect } from 'vitest';
import {
  AreaBudget, FX_FULL, FX_HALF_RES, FX_NO_PARTICLES, FX_STILL, STILL_T,
  fillBody, frameState, geomFromAlpha, hashId, lookFor, nz, slotAt,
} from '../layers/areaFx';

/** A filled circle, as a canvas would read one back: alpha per pixel. */
function circle(size: number) {
  const alpha = new Uint8Array(size * size);
  const c = size / 2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (Math.hypot(x + 0.5 - c, y + 0.5 - c) < c - 1) alpha[y * size + x] = 255;
  return geomFromAlpha(alpha, size, size, 19, c, c);
}

function body(element: string, id: string, t: number) {
  const g = circle(40);
  const data = new Uint8ClampedArray(g.w * g.h * 4);
  const seed = hashId(id);
  fillBody(data, g, lookFor(element)!, frameState(element, seed, t, 0), seed);
  return data;
}

describe('the effects are the same everywhere', () => {
  it('seeds from the id: the same id the same numbers, another id others', () => {
    expect(hashId('a1b2')).toBe(hashId('a1b2'));
    expect(hashId('a1b2')).not.toBe(hashId('a1b3'));
    expect(nz(12.3, 45.6)).toBe(nz(12.3, 45.6));
    expect(nz(12.3, 45.6)).toBeCloseTo(nz(12.3 + 256, 45.6 - 256), 12);
  });

  it('draws the same body for the same id and moment, another for another id', () => {
    for (const element of ['fire', 'water', 'lightning', 'radiant', 'thunder']) {
      expect(body(element, 'area-1', 3.2)).toEqual(body(element, 'area-1', 3.2));
    }
    expect(body('fire', 'area-1', 3.2)).not.toEqual(body('fire', 'area-2', 3.2));
    expect(body('fire', 'area-1', 3.2)).not.toEqual(body('fire', 'area-1', 3.3));
  });

  it('makes the still picture the same each time, its particles too', () => {
    expect(body('poison', 'still', STILL_T)).toEqual(body('poison', 'still', STILL_T));
    const at = (j: number) => { const s = slotAt(hashId('still'), 2, j, STILL_T, 0.6, 1.4); return [s.age, s.life, s.rand(), s.rand()]; };
    expect([0, 1, 2].map(at)).toEqual([0, 1, 2].map(at));
  });

  it('keeps the body no more than about 60 % opaque, inside the area only', () => {
    const data = body('necrotic', 'x', 1);
    let max = 0;
    for (let i = 3; i < data.length; i += 4) max = Math.max(max, data[i]);
    expect(max).toBeGreaterThan(0);
    expect(max).toBeLessThanOrEqual(Math.ceil(0.62 * 255));
    expect(data[3]).toBe(0);
  });

  it('has no effect for `none` or a name it does not know', () => {
    expect(lookFor('none')).toBeNull();
    expect(lookFor('banana')).toBeNull();
    expect(lookFor('toString')).toBeNull();
  });
});

describe('the time budget', () => {
  const frames = (b: AreaBudget, ms: number, n: number) => { for (let i = 0; i < n; i++) b.record(ms); };

  it('steps down from everything to no particles, half resolution, then the still picture', () => {
    const b = new AreaBudget(6, 15, 20);
    frames(b, 4, 15);
    expect(b.level).toBe(FX_FULL);
    frames(b, 9, 15);
    expect(b.level).toBe(FX_NO_PARTICLES);
    frames(b, 9, 15);
    expect(b.level).toBe(FX_HALF_RES);
    frames(b, 9, 15);
    expect(b.level).toBe(FX_STILL);
    frames(b, 9, 15);
    expect(b.level).toBe(FX_STILL);
  });

  it('stays still once still, until the areas change', () => {
    const b = new AreaBudget(6, 15, 1);
    frames(b, 9, 45);
    expect(b.level).toBe(FX_STILL);
    frames(b, 0.1, 15 * 50);
    expect(b.level).toBe(FX_STILL);
    b.reset();
    expect(b.level).toBe(FX_FULL);
  });

  it('steps back up after a calm while, waiting twice as long each time it had to step down again', () => {
    const b = new AreaBudget(6, 10, 2);
    frames(b, 9, 10);
    expect(b.level).toBe(FX_NO_PARTICLES);
    // The wait doubled with the step down: four calm windows, not two.
    frames(b, 1, 30);
    expect(b.level).toBe(FX_NO_PARTICLES);
    frames(b, 1, 10);
    expect(b.level).toBe(FX_FULL);
    frames(b, 9, 10);
    expect(b.level).toBe(FX_NO_PARTICLES);
    frames(b, 1, 70);
    expect(b.level).toBe(FX_NO_PARTICLES);
    frames(b, 1, 10);
    expect(b.level).toBe(FX_FULL);
  });

  it('does not step for a frame between the limits', () => {
    const b = new AreaBudget(6, 10, 1);
    frames(b, 9, 10);
    frames(b, 4, 200);
    expect(b.level).toBe(FX_NO_PARTICLES);
  });
});
