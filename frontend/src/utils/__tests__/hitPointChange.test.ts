import { describe, expect, it } from 'vitest';
import { applyHitPointChange } from '../rules/hitPoints';

// The map shows temporary hit points as "+x" after the bar: damage takes them first.
describe('applyHitPointChange', () => {
  it('takes damage from temporary hit points first, then from current ones', () => {
    expect(applyHitPointChange({ current: 24, max: 31, temp: 5 }, -3)).toEqual({ current: 24, max: 31, temp: 2 });
    expect(applyHitPointChange({ current: 24, max: 31, temp: 5 }, -8)).toEqual({ current: 21, max: 31, temp: 0 });
  });

  it('never refills temporary hit points by healing, and stops at 0 and the maximum', () => {
    expect(applyHitPointChange({ current: 20, max: 31, temp: 0 }, 50)).toEqual({ current: 31, max: 31, temp: 0 });
    expect(applyHitPointChange({ current: 4, max: 31, temp: 2 }, -40)).toEqual({ current: 0, max: 31, temp: 0 });
  });
});
