/**
 * The 5E sheet's inventory and attacks with a number left out.
 *
 * The schema lets an item go without a weight or a quantity and an attack
 * without a range. One item with no weight or quantity turned Total Weight
 * into 0.0 for the whole list, and the rows showed a bare "lb" or "ft".
 * The attacks are written as a stat block writes them.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { InventoryList } from '../components/InventoryList';
import { chooseOption } from '@/test/select';
import { AttacksList } from '../components/AttacksList';

describe('the inventory: equipped without proficiency', () => {
  const wizard = { armor: '', weapons: 'Daggers, quarterstaffs' };
  it('says why in the open row, and leaves the badge to the equipment places', () => {
    render(<InventoryList live={{} as never} proficiencies={{ ...wizard, armor: 'None' }} inventory={[{ name: 'Ring mail', equipped: true }, { name: 'Dagger', equipped: true }]} />);
    expect(screen.queryByRole('img', { name: 'Not proficient' })).toBeNull();
    expect(screen.queryByText(/Fine if your DM allows it/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Details of Ring mail, in use' }));
    expect(screen.getByText('Not proficient. Fine if your DM allows it.')).toBeInTheDocument();
    expect(screen.getByText(/disadvantage on Strength and Dexterity checks, saves and attacks, and no spellcasting/)).toBeInTheDocument();
  });
  it('says nothing for an item in the backpack, or where the character is proficient', () => {
    render(<InventoryList proficiencies={wizard} inventory={[{ name: 'Longbow' }, { name: 'Dagger', equipped: true }]} />);
    expect(screen.queryByText('Not proficient')).toBeNull();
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
    expect(within(screen.getByRole('heading', { name: /^Inventory/ })).getByText('9 lb')).toBeInTheDocument();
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
    render(<InventoryList live={{ setItemQuantity } as never} inventory={[{ name: 'Arrows', quantity: 20 }]} />);
    const select = screen.getByRole('combobox', { name: 'Quantity of Arrows' });
    chooseOption(select, '5');
    expect(setItemQuantity).toHaveBeenCalledWith(0, 'Arrows', 5);
    expect(document.querySelector('[data-item-qty]')).toBeNull();
  });

  it('does not count the attuned items, nor warn past the limit: that is the equipment block\'s', () => {
    render(<InventoryList inventory={[1, 2, 3, 4].map((n) => ({ name: `Ring ${n}`, requiresAttunement: true, attuned: true }))} />);
    expect(screen.queryByText(/attuned/)).toBeNull();
    expect(screen.queryByText('Fine if your DM allows it')).toBeNull();
  });

  it('heads the list with the block head: the icon, the Sort field, and the weight beside the title', () => {
    render(<InventoryList inventory={[{ name: 'Rope', weight: 5 }]} strengthScore={10} />);
    expect(screen.getByRole('heading', { name: /^Inventory ?5 \/ 150 lb$/, level: 3 })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Sort inventory' })).toBeInTheDocument();
  });

  it('counts the coins in the weight where the campaign does: fifty weigh a pound', () => {
    const list = (coinWeight?: boolean) => <InventoryList inventory={[{ name: 'Rope', weight: 5 }]} strengthScore={10} currency={{ cp: 0, sp: 0, ep: 0, gp: 500, pp: 0 }} coinWeight={coinWeight} />;
    const { rerender } = render(list(true));
    expect(screen.getByRole('heading', { name: /^Inventory ?15 \/ 150 lb$/, level: 3 })).toBeInTheDocument();
    rerender(list());
    expect(screen.getByRole('heading', { name: /^Inventory ?5 \/ 150 lb$/, level: 3 })).toBeInTheDocument();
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

  it('keeps an item in use in its group, with a check on its symbol and no switch', () => {
    render(<InventoryList live={{ setItemQuantity: vi.fn() } as never} inventory={[{ name: 'Rope' }, { name: 'Ring', kind: 'ring', requiresAttunement: true, attuned: true, equipped: true }, { name: 'Staff', equipped: true }]} />);
    expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(['Rings1', 'Other2']);
    const inUse = (name: string) => !!screen.getByText(name).closest('li')!.querySelector('[data-in-use]');
    expect([inUse('Ring'), inUse('Staff'), inUse('Rope')]).toEqual([true, true, false]);
    expect(screen.getAllByRole('img', { name: 'In use' })).toHaveLength(2);
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.getByText('Ring').closest('li')).toHaveTextContent(/Attuned/);
  });

  it('ends the grey line with the value of one, short from 1000 gp, and keeps the exact number in the open row', () => {
    render(<InventoryList inventory={[{ name: 'Plate Armor', kind: 'armor', armor: { kind: 'heavy', base: 18 }, value: 1500, quantity: 2 }, { name: 'Torch', value: 0.01 }, { name: 'Rope' }]} />);
    const parts = (name: string) => [...screen.getByText(name).closest('li')!.querySelectorAll('.library-row-parts > span')].map((part) => part.textContent);
    expect(parts('Plate Armor')).toEqual(['Heavy', 'AC 18', '1.5k gp']);
    expect(parts('Torch')).toEqual(['1 cp']);
    expect(parts('Rope')).toEqual([]);
    fireEvent.click(screen.getByRole('button', { name: 'Details of Plate Armor' }));
    expect(screen.getByText('Value 1500 gp')).toBeInTheDocument();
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

describe('the inventory: spending charges for a bigger roll (p10)', () => {
  const wand = { name: 'Wand of Magic Missiles', charges: { max: 7, used: 5, recharge: 'dawn' as const }, useRoll: '3d4+3', useRollPerCharge: '1d4+1', useRollType: 'force' as const };
  const open = (ammoCharges: 'auto' | 'suggest' | 'manual') => {
    const useItem = vi.fn();
    render(<InventoryList live={{ useItem, ammoCharges } as never} inventory={[wand]} />);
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
    render(<InventoryList live={{ useItem, ammoCharges } as never} inventory={[web]} />);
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
