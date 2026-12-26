/** The 5E sheet's attacks with a number left out, and who can strike as a reaction. */
import { describe, it, expect } from 'vitest';
import { drawAttacks } from '@/test/attacksTab';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

describe('the attacks', () => {
  it('writes reach or range on an attack\'s line, and neither where it has none', () => {
    drawAttacks({ sheet: { inventory: [], attacks: [
      { name: 'Fist', attackBonus: 2, damageRoll: '1', damageType: 'bludgeoning' },
      { name: 'Spear', attackBonus: 4, damageRoll: '1d6+2', damageType: 'piercing', range: 5 },
      { name: 'Longbow', attackBonus: 5, damageRoll: '1d8+3', damageType: 'piercing', range: 150 },
    ] } as unknown as FifthEditionCharacterData });
    const line = (name: string) => document.querySelector(`[data-attack-entry="${name}"] .row`)!.textContent;
    expect(line('Fist')).not.toMatch(/Melee|Ranged|\d ft/);
    expect(line('Spear')).toContain('Melee 5 ft');
    expect(line('Longbow')).toContain('Ranged 150 ft');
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
