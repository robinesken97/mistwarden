// Added for Mistwarden on 2026-12-18 (table rules: the encumbrance variant on the sheet's speed).
import { describe, it, expect, vi } from 'vitest';
import userEvent from '@testing-library/user-event';
import { render, screen, within } from '@testing-library/react';
import { FifthEditionCharacterView } from '../FifthEditionCharacterView';
import { fifthEditionCharacter } from './fifthEditionFixture';

const speed = (weight: number, rules: unknown, trackEncumbrance = true, more: Record<string, unknown> = {}) => {
  render(<FifthEditionCharacterView
    character={fifthEditionCharacter({ baseSpeed: 30, speedMode: 'computed', stats: { ...(fifthEditionCharacter().data as { stats: object }).stats, strength: { score: 16, modifier: 3 } }, inventory: [{ name: 'Anvil', weight, quantity: 1 }], ...more })}
    trackEncumbrance={trackEncumbrance}
    rollRules={{ automation: {}, rules, tokenConditions: [] }}
  />);
  return screen.getByText('Speed', { selector: '[data-tile-label] span' }).closest('[data-tile-label]')!.parentElement as HTMLElement;
};

describe('the sheet\'s speed under the encumbrance variant', () => {
  const variant = { encumbrance: 'variant' };
  it('is the speed less 10 feet over 5 times Strength and 20 over 10 times (Strength 16)', () => {
    expect(within(speed(80, variant)).getByText('30')).toBeTruthy();
  });
  it('takes 10 feet off when encumbered', () => { expect(within(speed(81, variant)).getByText('20')).toBeTruthy(); });
  it('takes 20 feet off when heavily encumbered', () => { expect(within(speed(161, variant)).getByText('10')).toBeTruthy(); });
  it('takes nothing off under the simple rule, or with weight not tracked', () => {
    expect(within(speed(240, { encumbrance: 'simple' })).getByText('30')).toBeTruthy();
  });
  it('is 5 feet over the carrying capacity under either rule', () => { expect(within(speed(241, { encumbrance: 'simple' })).getByText('5')).toBeTruthy(); });
  it('takes nothing off where weight is not tracked', () => { expect(within(speed(400, variant, false)).getByText('30')).toBeTruthy(); });
});

// A heavy load (encumbrance variant) hinders weapon attacks, which use Strength or Dexterity, and not spell attacks, which use the casting ability (that case: encumbranceRolls.test.ts, spellAttack).
describe('attack rolls under a heavy load', () => {
  const heavy = (more: Record<string, unknown>) => {
    const onRoll = vi.fn().mockResolvedValue(true);
    render(<FifthEditionCharacterView
      character={fifthEditionCharacter({
        stats: { ...(fifthEditionCharacter().data as { stats: object }).stats, strength: { score: 10, modifier: 0 } },
        inventory: [{ name: 'Anvil', weight: 101, quantity: 1 }], ...more,
      })}
      onRoll={onRoll} trackEncumbrance rollRules={{ automation: {}, rules: { encumbrance: 'variant' }, tokenConditions: [] }}
    />);
    return onRoll;
  };

  it('rolls a weapon attack twice and keeps the lower', async () => {
    const onRoll = heavy({ attacks: [{ name: 'Greatsword', attackBonus: 5, damageRoll: '2d6+3', damageType: 'slashing' }] });
    await userEvent.click(screen.getByRole('button', { name: /To hit \+5/ }));
    expect(onRoll).toHaveBeenCalledWith('2d20kl1+5', expect.stringContaining('Heavily encumbered'));
  });
});
