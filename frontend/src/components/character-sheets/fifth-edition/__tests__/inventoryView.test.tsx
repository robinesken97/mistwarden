/**
 * The 5E sheet's inventory and attacks with a number left out.
 *
 * The schema lets an item go without a weight or a quantity and an attack
 * without a range. One item with no weight or quantity turned Total Weight
 * into 0.0 for the whole list, and the rows showed a bare "lb" or "ft".
 * The items are grouped Equipped and Backpack, the attacks written as a
 * stat block writes them.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { InventoryList } from '../components/InventoryList';
import { AttacksList } from '../components/AttacksList';

describe('the inventory: equipped without proficiency', () => {
  const wizard = { armor: '', weapons: 'Daggers, quarterstaffs' };
  it('turns the Equipped pill to the warning colours for armor and a martial weapon a wizard wears, with the reason behind the chevron', () => {
    render(<InventoryList live={{ toggleItemStatus: vi.fn() } as never} proficiencies={{ ...wizard, armor: 'None' }} inventory={[{ name: 'Ring mail', equipped: true }, { name: 'Longbow', equipped: true }, { name: 'Dagger', equipped: true }]} />);
    const pill = screen.getByRole('button', { name: /^Ring mail: Equipped, not proficient \(/ });
    expect(pill).toHaveClass('text-warning-ink');
    expect(pill.querySelector('svg')).not.toBeNull();
    expect(pill).toHaveTextContent('Equipped');
    expect(screen.getByRole('button', { name: /^Longbow: Equipped, not proficient/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Dagger: Equipped \(/ })).not.toHaveClass('text-warning-ink');
    // No extra line in the row: the words are behind the chevron.
    expect(screen.queryByText(/Fine if your GM allows it/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Details of Ring mail' }));
    expect(screen.getByText('Not proficient. Fine if your GM allows it.')).toBeInTheDocument();
    expect(screen.getByText(/disadvantage on Strength and Dexterity checks, saves and attacks, and no spellcasting/)).toBeInTheDocument();
  });
  it('says nothing for an item in the backpack, or where the character is proficient', () => {
    render(<InventoryList proficiencies={wizard} inventory={[{ name: 'Longbow' }, { name: 'Dagger', equipped: true }]} />);
    expect(screen.queryByRole('button', { name: /not proficient/ })).toBeNull();
  });
  it('lets the equip go through, and keeps the warning once it is stored', () => {
    const toggle = vi.fn();
    const live = { toggleItemStatus: toggle } as never;
    const { rerender } = render(<InventoryList live={live} proficiencies={wizard} inventory={[{ name: 'Longbow', quantity: 1 }]} />);
    fireEvent.click(screen.getByRole('button', { name: /^Longbow: Equip \(/ }));
    expect(toggle).toHaveBeenCalledWith(0, 'Longbow', 'equip');
    rerender(<InventoryList live={live} proficiencies={wizard} inventory={[{ name: 'Longbow', quantity: 1, equipped: true }]} />);
    expect(screen.getByRole('button', { name: /^Longbow: Equipped, not proficient/ })).toBeInTheDocument();
  });
});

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
    expect(screen.getAllByText(/^×/).map((q) => q.textContent)).toEqual(['×1', '×2', '×1']);
    fireEvent.click(screen.getByRole('button', { name: 'Details of Torch' }));
    expect(screen.getByText('2 lb')).toBeInTheDocument();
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

  it('shows the count in a column of its own at every width, and no weight for an item without one', () => {
    render(<InventoryList inventory={[{ name: 'Rope' }, { name: 'Torch', quantity: 12 }]} />);
    const counts = [...document.querySelectorAll('[data-item-qty]')];
    expect(counts.map((c) => c.textContent)).toEqual(['×1', '×12']);
    expect(counts[0].textContent).not.toMatch(/lb|—/);
    // A cell of the row's grid, after the name's, with figures that line up.
    expect(counts[0].parentElement).toContainElement(screen.getByText('Rope'));
    expect(counts[0]).toHaveClass('tabular-nums', 'lining-nums');
  });

  it('puts the weapon damage and range on the grey line and the other properties behind the chevron, with no semicolon', () => {
    render(<InventoryList inventory={[{ name: 'Longbow', quantity: 1, notes: '1d8 piercing; Ammunition (range 150/600), heavy, two-handed' }]} />);
    expect(screen.getByText('1d8 piercing · 150/600 ft')).toBeInTheDocument();
    expect(screen.queryByText(/;/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Details of Longbow' }));
    expect(screen.getByText(/Ammunition \(range 150\/600\), heavy, two-handed/)).toBeInTheDocument();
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
