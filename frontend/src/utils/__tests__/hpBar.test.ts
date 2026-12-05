// Added for Mistwarden on 2026-12-05.
import { describe, it, expect } from 'vitest';
import { hpBarSpans } from '../hpBar';

describe('hpBarSpans', () => {
  it('puts the temporary hit points straight after the hit points', () => {
    const s = hpBarSpans({ current: 4, max: 11, temp: 5 });
    expect(s.hp).toBeCloseTo(4 / 11);
    expect(s.temp).toBeCloseTo(5 / 11);
  });
  it('grows the track when both together pass the maximum', () => {
    expect(hpBarSpans({ current: 12, max: 12, temp: 4 })).toEqual({ hp: 0.75, temp: 0.25 });
  });
  it('is empty without a maximum', () => {
    expect(hpBarSpans({ current: 0, max: 0, temp: 0 })).toEqual({ hp: 0, temp: 0 });
  });
});
