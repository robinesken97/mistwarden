/** The 5E sheet's attacks with a number left out, written as a stat block writes them, and who can strike as a reaction. */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AttacksList } from '../components/AttacksList';

describe('the attacks', () => {
  it('writes an attack with no range without reach or range', () => {
    render(<AttacksList attacks={[{ name: 'Fist', attackBonus: 2, damageRoll: '1', damageType: 'bludgeoning' }]} />);
    const line = screen.getByText('Fist.').closest('p') as HTMLElement;
    expect(line.textContent).toBe('Fist. Weapon Attack: +2 to hit Hit: 1 bludgeoning damage.');
    expect(line.textContent).not.toMatch(/reach|range|ft/);
  });

  it('writes melee and ranged attacks as a stat block does', () => {
    render(<AttacksList attacks={[
      { name: 'Spear', attackBonus: 4, damageRoll: '1d6+2', damageType: 'piercing', range: 5 },
      { name: 'Longbow', attackBonus: 5, damageRoll: '1d8+3', damageType: 'piercing', range: 150 },
    ]} />);
    expect(screen.getByText('Spear.').closest('p')!.textContent).toBe('Spear. Melee Weapon Attack: +4 to hit, reach 5 ft. Hit: 1d6 + 2 piercing damage.');
    expect(screen.getByText('Longbow.').closest('p')!.textContent).toBe('Longbow. Ranged Weapon Attack: +5 to hit, range 150 ft. Hit: 1d8 + 3 piercing damage.');
  });
});

describe('opportunity attacks', () => {
  it('come from melee attacks to hand: an item named so only while equipped, a natural weapon always', async () => {
    const { opportunityAttacks } = await import('../components/AttacksList');
    const attacks = [
      { name: 'Dagger', attackBonus: 4, range: 5 },
      { name: 'Quarterstaff', attackBonus: 2, range: 5 },
      { name: 'Bite', attackBonus: 3 },
      { name: 'Longbow', attackBonus: 5, range: 150 },
    ];
    const inventory = [{ name: 'Dagger', equipped: false }, { name: 'quarterstaff', equipped: true }];
    expect(opportunityAttacks(attacks, inventory)).toEqual(['Quarterstaff', 'Bite']);
  });
});
