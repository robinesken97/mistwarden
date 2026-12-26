// Added for Mistwarden on 2026-12-26.
/** Spike Growth's thorns: no two on top of each other, denser at the edge, nearly none in the middle. */
import { describe, it, expect } from 'vitest';
import { thornSpots } from '../layers/drawAreaLooks';

describe('thornSpots', () => {
  it('keeps them a cane apart and at the edge', () => {
    const spots = thornSpots({ kind: 'circle', centre: { x: 0, y: 0 }, radius: 200 }, 50, 'spikes');
    expect(spots.length).toBeGreaterThan(30);
    spots.forEach((a, i) => spots.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(28)));
    const from = spots.map((s) => Math.hypot(s.x, s.y));
    // The outer ring holds most; the middle half of the radius next to none.
    expect(from.filter((d) => d > 140).length).toBeGreaterThan(spots.length * 0.6);
    expect(from.filter((d) => d < 100).length).toBeLessThan(spots.length * 0.15);
  });

  it('are kept for the same outline, square and seed: they are asked for every frame', () => {
    const outline = { kind: 'circle' as const, centre: { x: 500, y: 500 }, radius: 200 };
    const first = thornSpots(outline, 50, 'a');
    expect(thornSpots({ ...outline }, 50, 'a')).toBe(first);
    expect(thornSpots(outline, 50, 'b')).not.toBe(first);
  });
});
