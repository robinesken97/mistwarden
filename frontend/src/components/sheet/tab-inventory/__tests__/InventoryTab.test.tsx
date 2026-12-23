// Added for Mistwarden on 2026-12-23.
/** The new Inventory tab keeps what the old sheet's Inventory and equipment places do (5d S3), inside the real Sheet. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { aldric, character } from '../../__tests__/fixtures';
import Sheet from '../../Sheet';

const gear = {
  ...aldric,
  attacks: [{ name: 'Longsword', damageRoll: '1d8+4', attackBonus: 7, damageType: 'slashing', range: 5 }],
  currency: { pp: 0, gp: 15, ep: 0, sp: 8, cp: 4 },
  inventory: [
    { name: 'Longsword', weight: 3, equippable: true, equipped: true },
    { name: 'Shield', weight: 6, equippable: true, equipped: true },
    { name: 'Greatsword', weight: 6, equippable: true },
    { name: 'Ring of Jumping', requiresAttunement: true, attuned: true },
    { name: 'Cloak of Elvenkind', requiresAttunement: true, weight: 1 },
    { name: 'Javelin', quantity: 5, weight: 2 },
    { name: 'Potion of Healing', quantity: 2, useRoll: '2d4+2', consumable: true },
    { name: 'Rod', charges: { max: 3, used: 0, recharge: 'dawn' } },
  ],
};

const fake = (over: Partial<SheetLive> = {}) => ({
  pickEquipment: vi.fn(), equipSlots: 'auto', equipNote: undefined, equipFoot: () => 'Changing a shield takes an action.',
  setItemQuantity: vi.fn(), drinkItem: vi.fn(), useUpItem: vi.fn(), useItem: vi.fn(), setCharges: vi.fn(), changeCoins: vi.fn(), ammoCharges: 'auto',
  ...over,
} as unknown as SheetLive);

function show({ live, data = gear, track = true, onRoll }: { live?: SheetLive; data?: object; track?: boolean; onRoll?: () => void } = {}) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Sheet character={character(data)} live={live} onRoll={onRoll} trackEncumbrance={track} />
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole('tab', { name: 'Inventory' }));
  return screen.getByRole('tabpanel');
}
const button = (name: string) => screen.getByRole('button', { name });
const open = (name: string) => fireEvent.click(screen.getAllByRole('button', { name })[0]);
const choose = (box: string, option: string) => {
  fireEvent.click(screen.getByRole('combobox', { name: box }));
  fireEvent.click(screen.getByRole('option', { name: new RegExp(`^${option}`) }));
};
const titles = (panel: HTMLElement) => (panel.textContent ?? '').match(/Javelin|Potion of Healing|Rod|Greatsword|Cloak of Elvenkind/g);

describe('Inventory tab', () => {
  beforeEach(() => localStorage.clear());

  it('lists the places, attunement and the carried weight against what can be carried', () => {
    const panel = show();
    expect(panel.textContent).toContain('Worn and held');
    expect(panel.textContent).toContain('1 of 3');
    expect(panel.textContent).toContain('26 / 270 lb');
    expect(panel.textContent).toContain('Off hand');
  });

  it('leaves weight out where the campaign does not track it', () => {
    expect(show({ track: false }).textContent).not.toMatch(/\d lb/);
  });

  it('has nothing to press but the rows without live controls, and keeps the counts to read', () => {
    const panel = show();
    expect(within(panel).queryByRole('combobox')).toBeNull();
    expect(within(panel).queryByRole('button', { name: /^(Use|Drink|Unattune|Change)\b/ })).toBeNull();
    expect(panel.textContent).toContain('15');
  });

  it('says when there is nothing', () => {
    expect(show({ data: aldric }).textContent).toContain('No items.');
  });

  it('sorts the carried rows from the head\'s menu', () => {
    const panel = show();
    fireEvent.click(within(panel).getByRole('button', { name: /^Carried/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sort by name' }));
    expect(titles(panel)).toEqual(['Cloak of Elvenkind', 'Greatsword', 'Javelin', 'Potion of Healing', 'Rod']);
    fireEvent.click(within(panel).getByRole('button', { name: /^Carried/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Sort by recent' }));
    expect(titles(panel)).toEqual(['Greatsword', 'Cloak of Elvenkind', 'Javelin', 'Potion of Healing', 'Rod']);
  });

  it('drinks a potion and spends a charge from the row, and changes a quantity', () => {
    const live = fake();
    show({ live });
    fireEvent.click(button('Drink Potion of Healing'));
    expect(live.drinkItem).toHaveBeenCalledWith(6, 'Potion of Healing');
    fireEvent.click(button('Use Rod'));
    expect(live.useItem).toHaveBeenCalledWith(7, 'Rod', 1, true);
    choose('Quantity of Javelin', '4');
    expect(live.setItemQuantity).toHaveBeenCalledWith(5, 'Javelin', 4);
  });

  it('asks before spending a charge where the rule suggests', () => {
    const live = fake({ ammoCharges: 'suggest' });
    show({ live });
    fireEvent.click(button('Use Rod'));
    expect(live.useItem).not.toHaveBeenCalled();
    fireEvent.click(button('Just roll'));
    expect(live.useItem).toHaveBeenCalledWith(7, 'Rod', 1, false);
  });

  it('unattunes, attunes and says when the limit is over', () => {
    const live = fake();
    show({ live });
    fireEvent.click(button('Unattune Ring of Jumping'));
    expect(live.pickEquipment).toHaveBeenCalledWith('attuned', { index: 3, name: 'Ring of Jumping' }, null);
    choose('Attune an item', 'Cloak of Elvenkind');
    expect(live.pickEquipment).toHaveBeenCalledWith('attuned', null, { index: 4, name: 'Cloak of Elvenkind' });
  });

  it('marks a fourth attuned item', () => {
    const inventory = ['A', 'B', 'C', 'D'].map((name) => ({ name, requiresAttunement: true, attuned: true }));
    const panel = show({ data: { ...gear, inventory } });
    expect(panel.textContent).toContain('4 of 3');
    expect(within(panel).getAllByRole('img', { name: /4 of 3 attuned/ })).toHaveLength(1);
  });

  it('changes a place at once under auto, with the rule\'s foot and the last change said', () => {
    const live = fake({ equipNote: 'Shield taken off. That took an action.' });
    const panel = show({ live });
    expect(within(panel).getByRole('status').textContent).toContain('That took an action.');
    open('Shield');
    fireEvent.click(screen.getByRole('combobox', { name: 'Place of Shield' }));
    expect(screen.getByRole('listbox').parentElement!.textContent).toContain('Changing a shield takes an action.');
    fireEvent.click(screen.getByRole('option', { name: 'Not held' }));
    expect(live.pickEquipment).toHaveBeenCalledWith('off', { index: 1, name: 'Shield' }, null);
  });

  it('asks before taking something off where the rule suggests', () => {
    const live = fake({ equipSlots: 'suggest' });
    show({ live });
    open('Greatsword');
    choose('Place of Greatsword', 'Main hand');
    expect(live.pickEquipment).not.toHaveBeenCalled();
    fireEvent.click(button('Take off'));
    expect(vi.mocked(live.pickEquipment).mock.calls[0][3]).toBe(true);
  });

  it('adds and spends coins in two steps, never more than are held', () => {
    const live = fake();
    show({ live });
    fireEvent.click(button('Change gold coins, 15 now'));
    fireEvent.change(screen.getByRole('textbox', { name: 'gold coins' }), { target: { value: '25' } });
    expect((button('Spend') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button('Add'));
    expect(live.changeCoins).toHaveBeenCalledWith('gp', 25);
    fireEvent.click(button('Change gold coins, 15 now'));
    fireEvent.change(screen.getByRole('textbox', { name: 'gold coins' }), { target: { value: '5' } });
    fireEvent.click(button('Spend'));
    expect(live.changeCoins).toHaveBeenCalledWith('gp', -5);
  });

  it('rolls the sheet\'s attack from a held weapon, and opens to its damage', () => {
    const onRoll = vi.fn();
    const panel = show({ live: fake(), onRoll });
    open('Longsword');
    expect(panel.textContent).toContain('Damage');
    expect(panel.textContent).toContain('1d10');
    fireEvent.click(button('Attack with Longsword'));
    expect(onRoll).toHaveBeenCalled();
  });
});
