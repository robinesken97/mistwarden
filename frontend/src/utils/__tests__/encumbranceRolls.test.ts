// Added for Mistwarden on 2026-12-18 (table rules: a heavy load under the encumbrance variant).
import { describe, expect, it } from 'vitest';
import { applyRollMode } from '../rollModes';

describe('a roll with a heavy load', () => {
  const roll = (kind: 'check' | 'save' | 'attack', ability: 'strength' | 'wisdom', heavyLoad?: boolean) =>
    applyRollMode('1d20+3', 'Test', 'normal', 'FIFTH_EDITION', { kind, ability, heavyLoad });

  it('is rolled twice, the lower kept, on a Strength check or save and an attack', () => {
    for (const kind of ['check', 'save', 'attack'] as const) {
      const rolled = roll(kind, 'strength', true);
      expect(rolled.expression).toBe('2d20kl1+3');
      expect(rolled.reasons).toContainEqual({ label: 'Heavily encumbered', effect: 'dis' });
      expect(rolled.purpose).toContain('Heavily encumbered');
    }
  });

  it('is rolled as ever on a spell attack, which uses the casting ability', () => {
    const rolled = applyRollMode('1d20+3', 'Fire Bolt Attack', 'normal', 'FIFTH_EDITION', { kind: 'attack', heavyLoad: true, spellAttack: true });
    expect(rolled.expression).toBe('1d20+3');
  });

  it('is rolled as ever without the load, or on a mental ability', () => {
    expect(roll('check', 'strength').expression).toBe('1d20+3');
    expect(roll('check', 'strength', false).expression).toBe('1d20+3');
    expect(roll('check', 'wisdom', true).expression).toBe('1d20+3');
  });
});
