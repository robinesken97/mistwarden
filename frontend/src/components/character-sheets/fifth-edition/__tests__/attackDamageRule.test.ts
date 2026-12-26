// Added for Mistwarden on 2026-12-14.
/**
 * The Attack and damage rule (utils/rules/attackAutomation.ts): auto rolls the damage once after a hit, suggest and a hit the
 * sheet cannot tell offer it, manual only shows. What the sheet's attack rows do with it: sheet/__tests__/fight.test.tsx.
 */
import { describe, it, expect } from 'vitest';
import { afterAttack, attackDamageMode, attackOutcome } from '@/utils/rules/attackAutomation';

describe('what follows an attack roll', () => {
  it('reads the rule, suggest where it was never set', () => {
    expect(attackDamageMode({ attackDamage: 'auto' })).toBe('auto');
    expect(attackDamageMode({ attackDamage: 'manual' })).toBe('manual');
    expect(attackDamageMode({})).toBe('suggest');
    expect(attackDamageMode(null)).toBe('suggest');
    expect(attackDamageMode({ attackDamage: 'sometimes' })).toBe('suggest');
  });

  it('hits on a natural 20, misses on a natural 1, else the total against the AC, unknown without one', () => {
    expect(attackOutcome(5, 20, 30)).toBe('hit');
    expect(attackOutcome(25, 1, 10)).toBe('miss');
    expect(attackOutcome(15, null, 15)).toBe('hit');
    expect(attackOutcome(14, null, 15)).toBe('miss');
    expect(attackOutcome(14, null, null)).toBe('unknown');
    // A miss by itself is logged as 0: no damage is offered.
    expect(attackOutcome(0, null, null)).toBe('miss');
  });

  it('auto rolls a known hit and offers an unknown one; suggest offers; manual and a miss do nothing', () => {
    expect(afterAttack('auto', 'hit')).toBe('roll');
    expect(afterAttack('auto', 'unknown')).toBe('offer');
    expect(afterAttack('auto', 'miss')).toBe('none');
    expect(afterAttack('suggest', 'hit')).toBe('offer');
    expect(afterAttack('suggest', 'unknown')).toBe('offer');
    expect(afterAttack('manual', 'hit')).toBe('none');
  });
});
