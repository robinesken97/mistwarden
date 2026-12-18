// Added for Mistwarden on 2026-12-18 (table rules: the encumbrance variant on the sheet's speed).
import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import { fifthEditionCharacter } from './fifthEditionFixture';

const speed = (weight: number, rules: unknown, trackEncumbrance = true, more: Record<string, unknown> = {}) => {
  render(<FifthEditionCharacterView
    character={fifthEditionCharacter({ baseSpeed: 30, speedMode: 'computed', stats: { ...(fifthEditionCharacter().data as { stats: object }).stats, strength: { score: 16, modifier: 3 } }, inventory: [{ name: 'Anvil', weight, quantity: 1 }], ...more })}
    trackEncumbrance={trackEncumbrance}
    rollRules={{ automation: {}, rules, tokenConditions: [] }}
  />);
  return screen.getByText('Speed', { selector: '[data-tile-label]' }).parentElement as HTMLElement;
};

describe('the sheet\'s speed under the encumbrance variant', () => {
  const variant = { encumbrance: 'variant' };
  it('is the speed less 10 feet over 5 times Strength and 20 over 10 times (Strength 16)', () => {
    expect(within(speed(80, variant)).getByText('30')).toBeTruthy();
  });
  it('takes 10 feet off when encumbered', () => { expect(within(speed(81, variant)).getByText('20')).toBeTruthy(); });
  it('takes 20 feet off when heavily encumbered', () => { expect(within(speed(161, variant)).getByText('10')).toBeTruthy(); });
  it('takes nothing off under the simple rule, or with weight not tracked', () => {
    expect(within(speed(400, { encumbrance: 'simple' })).getByText('30')).toBeTruthy();
  });
  it('takes nothing off where weight is not tracked', () => { expect(within(speed(400, variant, false)).getByText('30')).toBeTruthy(); });
});
