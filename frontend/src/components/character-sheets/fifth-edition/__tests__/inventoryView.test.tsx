/**
 * The 5E sheet's inventory and attacks with a number left out.
 *
 * The schema lets an item go without a weight or a quantity and an attack
 * without a range. One item with no weight or quantity turned Total Weight
 * into 0.0 for the whole list, and the rows showed a bare "lb" or "ft".
 * The items are grouped Equipped and Backpack, the attacks written as a
 * stat block writes them.
 */
import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { InventoryList } from '../components/InventoryList';
import { AttacksList } from '../components/AttacksList';

describe('the inventory', () => {
  it('counts an item with no weight as weighing nothing and one with no quantity as one', () => {
    render(
      <InventoryList
        inventory={[
          { name: 'Rope' },
          { name: 'Torch', weight: 1, quantity: 2 },
          { name: 'Bedroll', weight: 7 },
        ]}
      />
    );
    expect(screen.getByText('0 / 3 attuned').parentElement).toHaveTextContent('0 / 3 attuned · 9 lb');
    expect(screen.getByText('×2 · 2 lb')).toBeInTheDocument();
    expect(screen.getByText('×1 · 7 lb')).toBeInTheDocument();
  });

  it('says past three attuned items in a warning tone with a hint, and refuses nothing', () => {
    render(<InventoryList inventory={[1, 2, 3, 4].map((n) => ({ name: `Ring ${n}`, requiresAttunement: true, attuned: true }))} />);
    expect(screen.getByText('4 / 3 attuned')).toHaveClass('text-warning-ink');
    expect(screen.getByText('Fine if your GM allows it')).toBeInTheDocument();
  });

  it('gives no hint at three', () => {
    render(<InventoryList inventory={[1, 2, 3].map((n) => ({ name: `Ring ${n}`, requiresAttunement: true, attuned: true }))} />);
    expect(screen.getByText('3 / 3 attuned')).not.toHaveClass('text-warning-ink');
    expect(screen.queryByText('Fine if your GM allows it')).toBeNull();
  });

  it('shows the count and no weight for an item without one, on a grey line under the name at every width', () => {
    render(<InventoryList inventory={[{ name: 'Rope' }]} />);
    const count = screen.getByText(/^×1/);
    expect(count.textContent).toBe('×1');
    expect(count.textContent).not.toMatch(/lb|—/);
    // A second line of the name's cell, no column of its own.
    expect(count.parentElement).toContainElement(screen.getByText('Rope'));
    expect(count).toHaveClass('block');
  });

  it('groups the equipped items before the backpack, and marks them', () => {
    render(<InventoryList inventory={[{ name: 'Rope' }, { name: 'Ring', attuned: true, equipped: true }, { name: 'Staff', equipped: true }]} />);
    const groups = screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent);
    expect(groups).toEqual(['Equipped', 'Backpack']);
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(items[0]).toContain('Ring');
    expect(items[0]).toContain('Attuned');
    expect(items[0]).not.toContain('Equipped');
    expect(items[1]).toContain('Staff');
    expect(items[1]).toContain('Equipped');
    expect(items[2]).toContain('Rope');
  });
});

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
    expect(screen.getByText('Spear.').closest('p')!.textContent).toBe('Spear. Melee Weapon Attack: +4 to hit, reach 5 ft. Hit: 1d6+2 piercing damage.');
    expect(screen.getByText('Longbow.').closest('p')!.textContent).toBe('Longbow. Ranged Weapon Attack: +5 to hit, range 150 ft. Hit: 1d8+3 piercing damage.');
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
