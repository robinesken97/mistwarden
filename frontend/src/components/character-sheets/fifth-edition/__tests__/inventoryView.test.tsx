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
import { render, screen, fireEvent, within } from '@testing-library/react';
import { InventoryList } from '../components/InventoryList';
import { chooseOption } from '@/test/select';
import { AttacksList } from '../components/AttacksList';

describe('the inventory: equipped without proficiency', () => {
  const wizard = { armor: '', weapons: 'Daggers, quarterstaffs' };
  it('says it on the row and in the switch\'s name for armor and a martial weapon a wizard wears, with the reason in the open row', () => {
    render(<InventoryList live={{ toggleItemStatus: vi.fn() } as never} proficiencies={{ ...wizard, armor: 'None' }} inventory={[{ name: 'Ring mail', equipped: true }, { name: 'Longbow', equipped: true }, { name: 'Dagger', equipped: true }]} />);
    const ring = screen.getByRole('switch', { name: 'Ring mail: equipped, not proficient' });
    expect(ring).toHaveAttribute('aria-checked', 'true');
    // A warning badge on the symbol (Robin 14.12.: not a part of the meta line), named to a screen reader, its words in a styled tooltip.
    expect(within(screen.getByText('Ring mail').closest('li')!.querySelector<HTMLElement>('[data-proficiency-badge]')!).getByRole('img', { name: 'Not proficient' })).toBeInTheDocument();
    expect(screen.getByText('Ring mail').closest('li')!.querySelector('.library-row-parts')?.textContent ?? '').not.toContain('Not proficient');
    expect(screen.getByRole('switch', { name: 'Longbow: equipped, not proficient' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Dagger: equipped' })).toBeInTheDocument();
    expect(screen.queryByText(/Fine if your DM allows it/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Details of Ring mail' }));
    expect(screen.getByText('Not proficient. Fine if your DM allows it.')).toBeInTheDocument();
    expect(screen.getByText(/disadvantage on Strength and Dexterity checks, saves and attacks, and no spellcasting/)).toBeInTheDocument();
  });
  it('says nothing for an item in the backpack, or where the character is proficient', () => {
    render(<InventoryList proficiencies={wizard} inventory={[{ name: 'Longbow' }, { name: 'Dagger', equipped: true }]} />);
    expect(screen.queryByText('Not proficient')).toBeNull();
  });
  it('lets the equip go through, and keeps the warning once it is stored', () => {
    const toggle = vi.fn();
    const live = { toggleItemStatus: toggle } as never;
    const { rerender } = render(<InventoryList live={live} proficiencies={wizard} inventory={[{ name: 'Longbow', quantity: 1 }]} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Longbow: equipped' }));
    expect(toggle).toHaveBeenCalledWith(0, 'Longbow', 'equip');
    rerender(<InventoryList live={live} proficiencies={wizard} inventory={[{ name: 'Longbow', quantity: 1, equipped: true }]} />);
    expect(screen.getByRole('switch', { name: 'Longbow: equipped, not proficient' })).toBeInTheDocument();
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
    expect(screen.getByText('0 / 3 attuned').parentElement).toHaveTextContent(/^0 \/ 3 attuned9 lb$/);
    // By name (all are Other): Bedroll, Rope, Torch.
    expect([...document.querySelectorAll('[data-item-qty]')].map((q) => q.textContent)).toEqual(['1', '1', '2']);
    fireEvent.click(screen.getByRole('button', { name: 'Details of Torch' }));
    expect(screen.getByText('2 lb')).toBeInTheDocument();
  });

  it('shows no weight in an open row where the campaign does not track encumbrance', () => {
    render(<InventoryList inventory={[{ name: 'Torch', weight: 1, quantity: 2, value: 0.01 }]} showWeight={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Details of Torch' }));
    expect(screen.getByText('Value 0.01 gp')).toBeInTheDocument();
    expect(screen.queryByText(/lb/)).toBeNull();
  });

  it('sets the quantity from its own select at the row\'s end', () => {
    const setItemQuantity = vi.fn();
    render(<InventoryList live={{ toggleItemStatus: vi.fn(), setItemQuantity } as never} inventory={[{ name: 'Arrows', quantity: 20 }]} />);
    const select = screen.getByRole('combobox', { name: 'Quantity of Arrows' });
    chooseOption(select, '5');
    expect(setItemQuantity).toHaveBeenCalledWith(0, 'Arrows', 5);
    expect(document.querySelector('[data-item-qty]')).toBeNull();
  });

  it('says past three attuned items in a warning tone with a hint, and refuses nothing', () => {
    render(<InventoryList inventory={[1, 2, 3, 4].map((n) => ({ name: `Ring ${n}`, requiresAttunement: true, attuned: true }))} />);
    expect(screen.getByText('4 / 3 attuned')).toHaveClass('text-warning-ink');
    expect(screen.getByText('Fine if your DM allows it')).toBeInTheDocument();
  });

  it('gives no hint at three', () => {
    render(<InventoryList inventory={[1, 2, 3].map((n) => ({ name: `Ring ${n}`, requiresAttunement: true, attuned: true }))} />);
    expect(screen.getByText('3 / 3 attuned')).not.toHaveClass('text-warning-ink');
    expect(screen.queryByText('Fine if your DM allows it')).toBeNull();
  });

  it('shows the count in a slot of its own at every width, and no weight for an item without one', () => {
    render(<InventoryList inventory={[{ name: 'Rope' }, { name: 'Torch', quantity: 12 }]} />);
    const counts = [...document.querySelectorAll('[data-item-qty]')];
    expect(counts.map((c) => c.textContent)).toEqual(['1', '12']);
    expect(counts[0].textContent).not.toMatch(/lb|—/);
    // A slot of the row's grid (StaticLibraryRow slots), after the name's, with figures that line up.
    expect(counts[0].closest('.library-row-slots')).toContainElement(screen.getByText('Rope'));
    expect(counts[0]).toHaveClass('tabular-nums', 'lining-nums');
  });

  it('puts the weapon damage on the grey line (its type as a symbol) and the rest of the notes in the open row, with no semicolon', () => {
    render(<InventoryList inventory={[{ name: 'Longbow', quantity: 1, notes: '1d8 piercing; Ammunition (range 150/600), heavy, two-handed' }]} />);
    const line = screen.getByText('Longbow').closest('li')!.querySelector('.library-row-parts')!;
    expect(line).toHaveTextContent(/^1d8$/);
    expect(within(line as HTMLElement).getByRole('img', { name: 'Piercing' })).toBeInTheDocument();
    expect(screen.queryByText(/;/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Details of Longbow' }));
    expect(screen.getByText(/Ammunition \(range 150\/600\), heavy, two-handed/)).toBeInTheDocument();
  });

  it('groups the equipped items before the rest, and marks the attuned', () => {
    render(<InventoryList inventory={[{ name: 'Rope' }, { name: 'Ring', attuned: true, equipped: true }, { name: 'Staff', equipped: true }]} />);
    const groups = screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent);
    // Typed by hand: no kind, so the rest is under Other (the sort's default is Type); each header says how many rows it holds.
    expect(groups).toEqual(['Equipped2', 'Other1']);
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(items[0]).toContain('Ring');
    expect(items[0]).toContain('Attuned');
    expect(items[1]).toContain('Staff');
    expect(items[1]).not.toContain('Attuned');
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

describe('the inventory: spending charges for a bigger roll (p10)', () => {
  const wand = { name: 'Wand of Magic Missiles', charges: { max: 7, used: 5, recharge: 'dawn' as const }, useRoll: '3d4+3', useRollPerCharge: '1d4+1', useRollType: 'force' as const };
  const open = (ammoCharges: 'auto' | 'suggest' | 'manual') => {
    const useItem = vi.fn();
    render(<InventoryList live={{ useItem, ammoCharges, toggleItemStatus: vi.fn() } as never} inventory={[wand]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Details of Wand of Magic Missiles' }));
    return useItem;
  };

  it('rolls 1d4+1 more per charge, never more charges than are left, and takes them off in auto', () => {
    const useItem = open('auto');
    // The die takes the place of the one-charge Use.
    expect(screen.queryByRole('button', { name: /^Use Wand of Magic Missiles, rolls/ })).toBeNull();
    expect(screen.getByRole('radio', { name: '3' })).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: '2' }));
    fireEvent.click(screen.getByRole('button', { name: 'Use Wand of Magic Missiles with 2 charges, rolls 4d4+4 force' }));
    expect(useItem).toHaveBeenCalledWith(0, 'Wand of Magic Missiles', 2, true);
  });

  it('asks first in suggest, and never takes them off by hand', () => {
    const asked = open('suggest');
    fireEvent.click(screen.getByRole('button', { name: /^Use Wand of Magic Missiles with 1 charge/ }));
    expect(asked).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Just roll' }));
    expect(asked).toHaveBeenCalledWith(0, 'Wand of Magic Missiles', 1, false);
  });

  it('rolls without spending in manual', () => {
    const useItem = open('manual');
    fireEvent.click(screen.getByRole('button', { name: /^Use Wand of Magic Missiles with 1 charge/ }));
    expect(useItem).toHaveBeenCalledWith(0, 'Wand of Magic Missiles', 1, false);
  });
});

describe('the inventory: one-tap Use follows the ammunition and charges rule as the wand die does', () => {
  const web = { name: 'Wand of Web', charges: { max: 7, used: 1, recharge: 'dawn' as const } };
  const open = (ammoCharges: 'auto' | 'suggest' | 'manual') => {
    const useItem = vi.fn();
    render(<InventoryList live={{ useItem, ammoCharges, toggleItemStatus: vi.fn() } as never} inventory={[web]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Details of Wand of Web' }));
    return useItem;
  };
  const use = () => fireEvent.click(screen.getByRole('button', { name: 'Use Wand of Web, 6 charges left' }));

  it('spends the charge in auto, and says so with the tile', () => {
    const useItem = open('auto');
    expect(screen.getByText('The app takes the charges off.')).toBeTruthy();
    use();
    expect(useItem).toHaveBeenCalledWith(0, 'Wand of Web', 1, true);
  });

  it('asks first in suggest: Spend takes it off, Just roll does not, Back asks nothing', () => {
    const useItem = open('suggest');
    use();
    expect(useItem).not.toHaveBeenCalled();
    expect(screen.getByText('Spend 1 charge?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.queryByText('Spend 1 charge?')).toBeNull();
    use();
    fireEvent.click(screen.getByRole('button', { name: 'Spend' }));
    expect(useItem).toHaveBeenLastCalledWith(0, 'Wand of Web', 1, true);
    use();
    fireEvent.click(screen.getByRole('button', { name: 'Just roll' }));
    expect(useItem).toHaveBeenLastCalledWith(0, 'Wand of Web', 1, false);
  });

  it('never spends in manual', () => {
    const useItem = open('manual');
    expect(screen.getByText('You count the charges by hand.')).toBeTruthy();
    use();
    expect(useItem).toHaveBeenCalledWith(0, 'Wand of Web', 1, false);
  });
});
