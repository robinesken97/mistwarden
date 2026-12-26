// Added for Mistwarden on 2026-12-26.
/** Spike Growth's thorns: no two on top of each other, denser at the edge, nearly none in the middle. */
import { describe, it, expect } from 'vitest';
import { thornSpots } from '../layers/drawAreaLooks';

describe('thornSpots', () => {
  it('keeps them half a square apart and at the edge', () => {
    const spots = thornSpots({ kind: 'circle', centre: { x: 0, y: 0 }, radius: 200 }, 50, 'spikes');
    expect(spots.length).toBeGreaterThan(30);
    spots.forEach((a, i) => spots.slice(i + 1).forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(25)));
    const from = spots.map((s) => Math.hypot(s.x, s.y));
    // The outer ring holds most; the middle half of the radius next to none.
    expect(from.filter((d) => d > 140).length).toBeGreaterThan(spots.length * 0.6);
    expect(from.filter((d) => d < 100).length).toBeLessThan(spots.length * 0.15);
  });
});
