// Added for Mistwarden on 2026-12-23.
/** The new Inventory tab keeps what the old sheet's Inventory and equipment places do (5d S3), inside the real Sheet. */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { api } from '@/services/api';
import { PLACE_SPELL_AREA_EVENT, SpellAreaCampaign, type SpellAoE } from '@/utils/spells';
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

function show({ live, data = gear, track = true, onRoll, campaignId = null, rules }: { live?: SheetLive; data?: object; track?: boolean; onRoll?: () => void; campaignId?: string | null; rules?: object } = {}) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Sheet character={character(data, { campaignId })} live={live} onRoll={onRoll} trackEncumbrance={track} rollRules={rules ? { rules } as never : undefined} />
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

  it('says the spell picked onto a scroll, closed in its line and opened as a fact', () => {
    const panel = show({ data: { ...gear, inventory: [{ name: 'Spell Scroll', scroll: { spell: 'Fireball', level: 3 } }] } });
    expect(within(panel).getByText('Fireball')).toBeInTheDocument();
    open('Spell Scroll');
    expect(within(panel).getByText('Spell')).toBeInTheDocument();
    expect(within(panel).getAllByText('Fireball')).toHaveLength(1);
  });

  // Also for a reader who cannot change the sheet: it shows an area and spends nothing.
  it('places an item\'s area from a button where the sheet\'s rows are not changed', async () => {
    const listed = vi.spyOn(api, 'listCampaignSpells').mockResolvedValue([]);
    const placed = vi.fn();
    window.addEventListener(PLACE_SPELL_AREA_EVENT, placed);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <SpellAreaCampaign.Provider value="c1">
          <Sheet character={character({ inventory: [{ name: 'Ball bearings (bag of 1000)' }, { name: 'Rope, hempen' }] }, { campaignId: null })} />
        </SpellAreaCampaign.Provider>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('tab', { name: 'Inventory' }));
    open('Rope, hempen');
    expect(screen.queryByRole('button', { name: /Place area|^More for/ })).toBeNull();
    open('Ball bearings (bag of 1000)');
    fireEvent.click(await screen.findByRole('button', { name: /Place area/ }));
    expect(screen.queryByRole('button', { name: /^More for/ })).toBeNull();
    window.removeEventListener(PLACE_SPELL_AREA_EVENT, placed);
    expect((placed.mock.calls[0][0] as CustomEvent<SpellAoE>).detail).toMatchObject({ label: 'Ball bearings' });
    listed.mockRestore();
  });

  it('lists the places, attunement and the carried weight against what can be carried', () => {
    const panel = show();
    expect(panel.textContent).toContain('Worn and held');
    expect(panel.textContent).toContain('1 of 3');
    expect(panel.textContent).toContain('26 / 270 lb');
    expect(panel.textContent).toContain('Off hand');
  });

  // Pact of the Blade names one melee weapon; the old window's row had the button.
  it('marks the weapon a feature names, melee for the pact weapon', () => {
    const markWeapon = vi.fn();
    const inventory = [...gear.inventory, { name: 'Longbow', weight: 2, equippable: true }];
    show({ live: fake({ markWeapon }), data: { ...gear, inventory, features: [{ name: 'Pact of the Blade', description: '' }] } });
    open('Greatsword');
    fireEvent.click(button('Pact weapon: Greatsword'));
    expect(markWeapon).toHaveBeenCalledWith(2, 'Greatsword', 'pactWeapon', true);
    open('Longbow');
    expect(screen.queryByRole('button', { name: 'Pact weapon: Longbow' })).toBeNull();
  });

  it('takes the Sacred Weapon on a ranged weapon too, and marks nothing without the feature or for who only looks', () => {
    const inventory = [{ name: 'Longbow', weight: 2, equippable: true }];
    const paladin = { ...gear, inventory, class: 'Paladin', level: 3, classes: [{ name: 'Paladin', level: 3, subclass: 'Oath of Devotion' }] };
    show({ live: fake({ markWeapon: vi.fn() }), data: paladin });
    open('Longbow');
    expect(button('Sacred Weapon: Longbow')).toBeInTheDocument();
    cleanup();
    show({ live: fake({ markWeapon: vi.fn() }), data: { ...gear, inventory } });
    open('Longbow');
    expect(screen.queryByRole('button', { name: /^(Pact weapon|Sacred Weapon): / })).toBeNull();
    cleanup();
    show({ data: paladin });
    open('Longbow');
    expect(screen.queryByRole('button', { name: /^(Pact weapon|Sacred Weapon): / })).toBeNull();
  });

  it('says why a worn item is used without proficiency, and nothing for one in the pack', () => {
    const inventory = [{ name: 'Ring Mail', equippable: true, equipped: true }, { name: 'Chain Mail', equippable: true }];
    show({ data: { ...gear, proficiencies: { armor: 'None', weapons: 'Daggers' }, inventory } });
    const warned = screen.getAllByRole('img', { name: /^Warning: Not proficient\. Fine if your DM allows it\./ });
    expect(warned).toHaveLength(1);
    expect(warned[0]).toHaveAccessibleName(expect.stringContaining('no spellcasting'));
  });

  it('counts the coins in the weight where the campaign does, fifty to a pound, and names push, drag or lift', () => {
    const data = { ...gear, currency: { pp: 0, gp: 500, ep: 0, sp: 0, cp: 0 }, inventory: [{ name: 'Rope', weight: 5 }] };
    show({ data, rules: { coinWeight: true } });
    expect(screen.getByText(/^15 \/ \d+ lb$/)).toHaveAttribute('title', expect.stringMatching(/^Push, drag or lift \d+ lb\.$/));
    cleanup();
    show({ data });
    expect(screen.getByText(/^5 \/ \d+ lb$/)).toBeInTheDocument();
  });

  it('unpacks a pack from its opened row, by the name it has', async () => {
    const inventory = [{ name: "Explorer's pack" }, { name: 'Torch', quantity: 2 }];
    const items = vi.spyOn(api, 'listCampaignItems').mockResolvedValue([]);
    let now: Array<{ name: string; quantity?: number }> = [];
    const addItems: SheetLive['addItems'] = async (add) => { now = add([{ name: 'Rope' }, ...inventory]); return true; };
    show({ live: fake({ addItems }), data: { ...gear, inventory } });
    open('Torch');
    expect(screen.queryByRole('button', { name: 'Unpack Torch' })).toBeNull();
    open("Explorer's pack");
    const unpack = () => screen.getByRole('button', { name: "Unpack Explorer's pack" });
    fireEvent.click(unpack());
    expect(unpack()).toBeDisabled();
    await waitFor(() => expect(now.map((row) => [row.name, row.quantity ?? 1]).slice(0, 3)).toEqual([['Rope', 1], ['Backpack', 1], ['Torch', 12]]));
    await waitFor(() => expect(unpack()).toBeEnabled());
    items.mockRestore();
  });

  it('keeps an item in a container and says when one is overfull, only where the campaign checks it', () => {
    const inventory = [{ name: 'Backpack' }, { name: 'Iron ingots', weight: 40, containedIn: 'Backpack' }, { name: 'Rope', weight: 10 }];
    const changeItem = vi.fn();
    show({ live: fake({ changeItem, removeItem: vi.fn() }), data: { ...gear, inventory }, rules: { containerCapacity: true } });
    expect(screen.getByRole('img', { name: /^Warning: Holds 40 lb, more than its 30 lb\./ })).toBeInTheDocument();
    open('Rope');
    choose('Rope is kept in', 'Backpack');
    expect(changeItem).toHaveBeenCalledWith(2, inventory[2], { ...inventory[2], containedIn: 'Backpack' });
    cleanup();
    show({ live: fake({ changeItem, removeItem: vi.fn() }), data: { ...gear, inventory } });
    open('Rope');
    expect(screen.queryByRole('combobox', { name: 'Rope is kept in' })).toBeNull();
    expect(screen.queryByRole('img', { name: /^Warning: Holds/ })).toBeNull();
  });

  it('says the value of one in the opened row, and drops the notes\' semicolons', () => {
    const inventory = [{ name: 'Plate Armor', armor: { kind: 'heavy', base: 18 }, value: 1500, quantity: 2 }, { name: 'Horn', notes: 'Old; dented' }];
    const panel = show({ data: { ...gear, inventory } });
    open('Plate Armor');
    expect(panel.textContent).toMatch(/Value1\D?500/);
    open('Horn');
    expect(panel.textContent).not.toContain(';');
  });

  it('offers Weight as a sort only where the campaign tracks it', () => {
    const panel = show({ track: false });
    fireEvent.click(within(panel).getByRole('button', { name: /^Carried/ }));
    expect(screen.getByRole('menuitem', { name: 'Sort by name' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Sort by weight' })).toBeNull();
  });

  describe('one-tap Use follows the ammunition and charges rule', () => {
    const inventory = [{ name: 'Wand of Web', charges: { max: 7, used: 1, recharge: 'dawn' } }];
    const press = (ammoCharges: 'auto' | 'suggest' | 'manual') => {
      const useItem = vi.fn();
      const panel = show({ live: fake({ useItem, ammoCharges }), data: { ...gear, inventory } });
      open('Wand of Web');
      return { useItem, panel, use: () => fireEvent.click(button('Use Wand of Web')) };
    };

    it('spends the charge in auto, and says so', () => {
      const { useItem, panel, use } = press('auto');
      expect(panel.textContent).toContain('The app takes the charges off.');
      use();
      expect(useItem).toHaveBeenCalledWith(0, 'Wand of Web', 1, true);
    });

    it('asks first in suggest: Spend takes it off, Just roll does not, Back asks nothing', () => {
      const { useItem, use } = press('suggest');
      use();
      fireEvent.click(button('Back'));
      expect(screen.queryByText('Spend 1 charge?')).toBeNull();
      expect(useItem).not.toHaveBeenCalled();
      use();
      fireEvent.click(button('Spend'));
      expect(useItem).toHaveBeenLastCalledWith(0, 'Wand of Web', 1, true);
      use();
      fireEvent.click(button('Just roll'));
      expect(useItem).toHaveBeenLastCalledWith(0, 'Wand of Web', 1, false);
    });

    it('never spends in manual, and says so', () => {
      const { useItem, panel, use } = press('manual');
      expect(panel.textContent).toContain('You count the charges by hand.');
      use();
      expect(useItem).toHaveBeenCalledWith(0, 'Wand of Web', 1, false);
    });
  });

  describe('spending more charges for a bigger roll, with no table', () => {
    const inventory = [{ name: 'Wand of Magic Missiles', charges: { max: 7, used: 5, recharge: 'dawn' }, useRoll: '3d4+3', useRollPerCharge: '1d4+1', useRollType: 'force' }];
    const press = (ammoCharges: 'auto' | 'suggest' | 'manual') => {
      const useItem = vi.fn();
      show({ live: fake({ useItem, ammoCharges }), data: { ...gear, inventory } });
      open('Wand of Magic Missiles');
      return useItem;
    };

    it('rolls 1d4+1 more per charge, never more charges than are left, and takes them off in auto', () => {
      const useItem = press('auto');
      expect(screen.queryByRole('button', { name: /^Use Wand of Magic Missiles, rolls/ })).toBeNull();
      expect(screen.getByRole('radio', { name: '3' })).toBeDisabled();
      fireEvent.click(screen.getByRole('radio', { name: '2' }));
      fireEvent.click(button('Use Wand of Magic Missiles with 2 charges, rolls 4d4+4 force'));
      expect(useItem).toHaveBeenCalledWith(0, 'Wand of Magic Missiles', 2, true);
    });

    it('asks first in suggest', () => {
      const useItem = press('suggest');
      fireEvent.click(screen.getByRole('button', { name: /^Use Wand of Magic Missiles with 1 charge/ }));
      expect(useItem).not.toHaveBeenCalled();
      fireEvent.click(button('Just roll'));
      expect(useItem).toHaveBeenCalledWith(0, 'Wand of Magic Missiles', 1, false);
    });

    it('rolls without spending in manual', () => {
      const useItem = press('manual');
      fireEvent.click(screen.getByRole('button', { name: /^Use Wand of Magic Missiles with 1 charge/ }));
      expect(useItem).toHaveBeenCalledWith(0, 'Wand of Magic Missiles', 1, false);
    });
  });

  it('marks Versatile with the symbol it has everywhere, the two arrows', () => {
    const panel = show({ data: { inventory: [{ name: 'Quarterstaff', equipped: true, kind: 'weapon', damage: '1d6 bludgeoning', properties: ['Versatile (1d8)'] }] } });
    open('Quarterstaff');
    expect(panel.querySelector('svg.lucide-arrow-left-right')).not.toBeNull();
    expect(panel.querySelector('svg.lucide-hand')).toBeNull();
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

  it('edits and removes a row from its "...", and adds at the end of Carried; who only looks sees none of it', async () => {
    const removeItem = vi.fn(async () => true), changeItem = vi.fn(async () => true), addItems = vi.fn(async () => true);
    show({ live: fake({ addItems, changeItem, removeItem }) });
    open('Javelin');
    fireEvent.click(button('More for Javelin'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Remove' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Remove item' })).getByRole('button', { name: 'Remove' }));
    expect(removeItem).toHaveBeenCalledWith(5, 'Javelin', { row: gear.inventory[5], twice: false });
    open('Greatsword');
    fireEvent.click(button('More for Greatsword'));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Old Greatsword' } });
    fireEvent.click(button('Save'));
    expect(changeItem).toHaveBeenCalledWith(2, gear.inventory[2], expect.objectContaining({ name: 'Old Greatsword', weight: 6 }), { row: gear.inventory[2], twice: false });
    fireEvent.click(await screen.findByRole('button', { name: 'Add item' }));
    fireEvent.click(button('Add'));
    expect(screen.getByText('Name this item.')).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Chalk' } });
    fireEvent.click(button('Add'));
    expect(addItems).toHaveBeenCalled();
  });

  it('has no "..." and no "Add item" for who only looks', () => {
    show();
    open('Javelin');
    expect(screen.queryByRole('button', { name: 'More for Javelin' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add item' })).toBeNull();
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

  it('presses nothing on a closed row, only in the opened one', () => {
    show({ live: fake() });
    expect(screen.queryByRole('button', { name: /^(Use|Drink|Unattune) / })).toBeNull();
    // The amount stays at the closed row's end.
    expect(screen.getByRole('combobox', { name: 'Quantity of Javelin' })).toBeTruthy();
  });

  it('drinks a potion and spends a charge in the opened row, and changes a quantity', () => {
    const live = fake();
    show({ live });
    open('Potion of Healing');
    fireEvent.click(button('Drink Potion of Healing'));
    expect(live.drinkItem).toHaveBeenCalledWith(6, 'Potion of Healing');
    open('Rod');
    fireEvent.click(button('Use Rod'));
    expect(live.useItem).toHaveBeenCalledWith(7, 'Rod', 1, true);
    choose('Quantity of Javelin', '4');
    expect(live.setItemQuantity).toHaveBeenCalledWith(5, 'Javelin', 4);
  });

  it('says the spell and the save DC where the item\'s roll grows with the charges', () => {
    const wand = { name: 'Wand of Fireballs', charges: { max: 7, used: 0, recharge: 'dawn' }, useRoll: '8d6', useRollPerCharge: '1d6' };
    const panel = show({ live: fake(), data: { ...gear, inventory: [wand] } });
    open('Wand of Fireballs');
    expect(panel.textContent).toContain('Fireball, save DC 15');
  });

  describe('a wand whose spell grows with its charges, at a table', () => {
    const wand = (name: string, used: number, max = 7) => ({ name, charges: { max, used, recharge: 'dawn' }, useRoll: '3d4+3', useRollPerCharge: '1d4+1' });
    const table = (over: Partial<SheetLive> = {}) => {
      const cast = vi.fn();
      return { cast, live: fake({ items: { table: { cast }, busy: null } as unknown as SheetLive['items'], ...over }) };
    };
    const levels = (spell: string) => { fireEvent.click(screen.getByRole('combobox', { name: `Charges for ${spell}` })); return screen.getAllByRole('option').map((o) => o.textContent); };

    it('casts its spell with the charges chosen, and has no bare roll beside it', () => {
      const { cast, live } = table();
      show({ live, data: { ...gear, inventory: [wand('Wand of Magic Missiles', 4)] } });
      open('Wand of Magic Missiles');
      expect(screen.queryByRole('button', { name: /^(Use|Roll) .*Wand of Magic Missiles|3d4/ })).toBeNull();
      expect(levels('Magic Missile')).toEqual(['1 charge, 1st level', '2 charges, 2nd level', '3 charges, 3rd level']);
      fireEvent.click(screen.getByRole('option', { name: /^2 charges/ }));
      fireEvent.click(button('Cast Magic Missile from Wand of Magic Missiles'));
      expect(cast.mock.calls).toEqual([[0, 'Wand of Magic Missiles', 'Magic Missile', undefined, 2]]);
    });

    it('asks first under Suggest, for the charges chosen', () => {
      const { cast, live } = table({ ammoCharges: 'suggest' });
      show({ live, data: { ...gear, inventory: [wand('Wand of Fireballs', 0)] } });
      open('Wand of Fireballs');
      choose('Charges for Fireball', '3 charges');
      fireEvent.click(button('Cast Fireball from Wand of Fireballs'));
      expect(cast).not.toHaveBeenCalled();
      fireEvent.click(button('Just cast'));
      expect(cast.mock.calls).toEqual([[0, 'Wand of Fireballs', 'Fireball', false, 3]]);
    });

    it('offers no more than the item casts at, and nothing to choose with one charge left', () => {
      const { cast, live } = table();
      show({ live, data: { ...gear, inventory: [wand('Staff of Healing', 0, 10), wand('Wand of Lightning Bolts', 6)] } });
      open('Staff of Healing');
      expect(levels('Cure Wounds').slice(-1)[0]).toBe('4 charges, 4th level');
      open('Wand of Lightning Bolts');
      expect(screen.queryByRole('combobox', { name: 'Charges for Lightning Bolt' })).toBeNull();
      fireEvent.click(button('Cast Lightning Bolt from Wand of Lightning Bolts'));
      expect(cast).toHaveBeenCalledWith(1, 'Wand of Lightning Bolts', 'Lightning Bolt', undefined, 1);
    });
  });

  it('asks before spending a charge where the rule suggests', () => {
    const live = fake({ ammoCharges: 'suggest' });
    show({ live });
    open('Rod');
    fireEvent.click(button('Use Rod'));
    expect(live.useItem).not.toHaveBeenCalled();
    fireEvent.click(button('Just roll'));
    expect(live.useItem).toHaveBeenCalledWith(7, 'Rod', 1, false);
  });

  it('unattunes, attunes and says when the limit is over', () => {
    const live = fake();
    show({ live });
    open('Ring of Jumping');
    fireEvent.click(button('Unattune Ring of Jumping'));
    expect(live.pickEquipment).toHaveBeenCalledWith('attuned', { index: 3, name: 'Ring of Jumping' }, null);
    choose('Attune an item', 'Cloak of Elvenkind');
    expect(live.pickEquipment).toHaveBeenCalledWith('attuned', null, { index: 4, name: 'Cloak of Elvenkind' });
  });

  it('says before the press what Attune and Unattune cost in a fight', () => {
    const equipFoot = vi.fn((changes: readonly string[]) => (changes.includes('worn') ? 'In combat, a worn item costs an action.' : undefined));
    const inventory = [...gear.inventory.slice(0, 4), { name: 'Cloak of Elvenkind', requiresAttunement: true }, { name: 'Amulet', requiresAttunement: true, attuned: true }];
    show({ live: fake({ equipFoot }), data: { ...gear, inventory } });
    // Attuning puts a worn item on, which the fight charges for.
    open('Cloak of Elvenkind');
    expect(screen.getByRole('button', { name: 'Attune to Cloak of Elvenkind' })).toHaveAccessibleDescription('In combat, a worn item costs an action.');
    // Giving up the attunement of something not worn changes nothing that is charged.
    open('Amulet');
    expect(screen.getByRole('button', { name: 'Unattune Amulet' })).not.toHaveAccessibleDescription();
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
    fireEvent.click(button('Take off Shield'));
    expect(vi.mocked(live.pickEquipment).mock.calls[0][3]).toBe(true);
    // Once.
    expect(screen.queryByRole('button', { name: 'Take off Shield' })).toBeNull();
  });

  it('says what an option and the question would cost in a fight', () => {
    const live = fake({ equipSlots: 'suggest', equipFoot: (changes) => (changes.includes('shield') ? 'In combat, a shield costs an action.' : undefined) });
    show({ live });
    open('Greatsword');
    choose('Place of Greatsword', 'Main hand');
    expect(screen.getByRole('alert').closest('[data-equip-confirm]')!.textContent).toContain('Taking off the Shield costs an action.');
    fireEvent.click(button('Cancel'));
    fireEvent.click(screen.getByRole('combobox', { name: 'Place of Greatsword' }));
    expect(screen.getByRole('option', { name: /^Main hand/ }).textContent).toContain('Taking off the Shield costs an action.');
    expect(live.pickEquipment).not.toHaveBeenCalled();
  });

  it('draws charges as dots up to ten and as a number above', () => {
    const live = fake();
    const inventory = [{ name: 'Rod', charges: { max: 3, used: 0, recharge: 'dawn' } }, { name: 'Staff', charges: { max: 20, used: 0, recharge: 'dawn' } }];
    const panel = show({ live, data: { ...gear, inventory } });
    open('Rod');
    fireEvent.click(button('Rod: charge 3 of 3'));
    expect(live.setCharges).toHaveBeenCalledWith(0, 'Rod', 1);
    open('Staff');
    expect(panel.textContent).toContain('20/20');
    expect(panel.querySelector('[data-recharge-tag]')).toBeNull();
  });

  it('keeps every item countable, at its row\'s end or else in the opened row', () => {
    const live = fake();
    show({ live });
    // A single weapon held and carried, an attuned and a charged item: none shows a number on its closed row.
    for (const [index, name] of [[0, 'Longsword'], [2, 'Greatsword'], [3, 'Ring of Jumping'], [7, 'Rod']] as const) {
      open(name);
      choose(`Quantity of ${name}`, '3');
      expect(live.setItemQuantity).toHaveBeenLastCalledWith(index, name, 3);
    }
    open('Javelin');
    expect(screen.getAllByRole('combobox', { name: 'Quantity of Javelin' })).toHaveLength(1);
  });

  it('puts what is pressed and the quantity under the facts and the text last', () => {
    show({ live: fake(), data: { ...gear, inventory: [{ name: 'Ring of Jumping', requiresAttunement: true, attuned: true, notes: 'Jump three times as far.' }] } });
    open('Ring of Jumping');
    const text = screen.getByText('Jump three times as far.');
    for (const above of [button('Unattune Ring of Jumping'), screen.getByRole('combobox', { name: 'Quantity of Ring of Jumping' })]) {
      expect(above.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
  });

  it('opens on the buttons, then the facts, and calls a drink a drink', () => {
    const live = fake();
    show({ live, data: { ...gear, inventory: [{ name: 'Potion of Healing', weight: 0.5, useRoll: '2d4+2', consumable: true }, { name: 'Ring of Jumping', quantity: 2, weight: 1, requiresAttunement: true, attuned: true }] } });
    open('Potion of Healing');
    const drink = button('Drink Potion of Healing');
    expect(drink.textContent).toBe('Drink');
    expect(drink.compareDocumentPosition(screen.getByText('Weight')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('gives the focus to the row after Unattune, when its button is gone', () => {
    const client = new QueryClient();
    const sheet = (attuned: boolean) => (
      <QueryClientProvider client={client}><Sheet character={character({ ...gear, inventory: [{ name: 'Ring of Jumping', requiresAttunement: true, attuned }] }, { campaignId: null })} live={fake()} /></QueryClientProvider>
    );
    const { rerender } = render(sheet(true));
    fireEvent.click(screen.getByRole('tab', { name: 'Inventory' }));
    open('Ring of Jumping');
    // Under the button the quantity is as high as its fill, never pulled onto the words above (the select's fill lay on a note).
    expect(screen.getByText('Quantity').parentElement!.className).toContain('pointer-fine:-my-1.5');
    fireEvent.click(button('Unattune Ring of Jumping'));
    rerender(sheet(false));
    expect(document.activeElement).toBe(button('Ring of Jumping'));
  });

  it('says a number that cannot be changed as a fact', () => {
    const panel = show({ data: { ...gear, inventory: [{ name: 'Ring of Jumping', quantity: 2, attuned: true, requiresAttunement: true }] } });
    open('Ring of Jumping');
    expect(within(panel).getByText('Quantity')).toBeTruthy();
  });

  it('has no recharge line for charges that never come back', () => {
    const panel = show({ data: { ...gear, inventory: [{ name: 'Rod', charges: { max: 3, used: 1, recharge: 'none' } }] } });
    open('Rod');
    expect(panel.textContent).toContain('2 of 3 charges');
    expect(panel.textContent).not.toMatch(/Recharge|none rest/);
  });

  it.each(['auto', 'suggest', 'manual'] as const)('has Use off at no charges left (%s)', (ammoCharges) => {
    const empty = { max: 3, used: 3, recharge: 'dawn' };
    show({ live: fake({ ammoCharges }), data: { ...gear, inventory: [{ name: 'Rod', charges: empty }, { name: 'Wand', kind: 'wand', equippable: true, equipped: true, charges: empty }] } });
    open('Rod');
    expect((button('Use Rod') as HTMLButtonElement).disabled).toBe(true);
    open('Wand');
    expect((button('Use Wand') as HTMLButtonElement).disabled).toBe(true);
  });

  it('never spends another item\'s charge when the list moved under the question', () => {
    const live = fake({ ammoCharges: 'suggest' });
    const client = new QueryClient();
    const rod = (name: string) => ({ name, charges: { max: 3, used: 0, recharge: 'dawn' } });
    const sheet = (inventory: object[]) => (
      <QueryClientProvider client={client}><Sheet character={character({ ...gear, inventory }, { campaignId: null })} live={live} /></QueryClientProvider>
    );
    const { rerender } = render(sheet([rod('Rod'), rod('Staff')]));
    fireEvent.click(screen.getByRole('tab', { name: 'Inventory' }));
    open('Rod');
    fireEvent.click(button('Use Rod'));
    expect(button('Spend')).toBeTruthy();
    rerender(sheet([rod('Staff')]));
    expect(screen.queryByRole('button', { name: 'Spend' })).toBeNull();
    expect(live.useItem).not.toHaveBeenCalled();
  });

  it('keeps the charge\'s Use beside Drink for a consumable with charges', () => {
    const live = fake();
    show({ live, data: { ...gear, inventory: [{ name: 'Potion of Healing', useRoll: '2d4+2', charges: { max: 2, used: 0, recharge: 'none' } }] } });
    open('Potion of Healing');
    expect(button('Drink Potion of Healing').textContent).toBe('Drink');
    fireEvent.click(button('Use Potion of Healing, 2 charges left'));
    expect(live.useItem).toHaveBeenCalledWith(0, 'Potion of Healing', 1, true);
  });

  it('gives the focus back to the row after a question, and to the place question when it opens', () => {
    show({ live: fake({ ammoCharges: 'suggest', equipSlots: 'suggest' }) });
    open('Rod');
    fireEvent.click(button('Use Rod'));
    fireEvent.click(button('Just roll'));
    expect(document.activeElement).toBe(button('Rod'));
    // An answer that saves nothing gives the focus once: a later render never pulls it back.
    (document.activeElement as HTMLElement).blur();
    open('Javelin');
    expect(document.activeElement).not.toBe(button('Rod'));
    open('Greatsword');
    choose('Place of Greatsword', 'Main hand');
    expect(document.activeElement).toBe(document.querySelector('[data-equip-confirm]'));
    fireEvent.click(button('Cancel'));
    expect(document.activeElement).toBe(button('Greatsword'));
  });

  it('ends a linked SRD item with its text and the SRD\'s short name', async () => {
    const item = { id: 'i1', name: 'Ring of Jumping', source: 'srd', campaignId: null, kind: 'ring', properties: [], updatedAt: '2026-12-22', description: 'A ring that helps you jump.' };
    vi.spyOn(api, 'listCampaignItems').mockResolvedValue([item] as never);
    vi.spyOn(api, 'getCampaignItem').mockResolvedValue(item as never);
    const panel = show({ campaignId: 'k1', data: { ...gear, inventory: [{ name: 'Ring of Jumping', libraryItemId: 'i1' }] } });
    open('Ring of Jumping');
    expect(await within(panel).findByText('A ring that helps you jump.')).toBeInTheDocument();
    expect(panel.textContent).toContain('Source: SRD 5.1');
    vi.restoreAllMocks();
  });

  it('says who may attune, and a weapon\'s properties while it is in the pack', async () => {
    const item = { id: 'i1', name: 'Ring of Jumping', source: 'srd', campaignId: null, kind: 'ring', properties: [], updatedAt: '2026-12-22', description: null, requiresAttunement: true, attunementNote: 'by a wizard' };
    vi.spyOn(api, 'listCampaignItems').mockResolvedValue([item] as never);
    vi.spyOn(api, 'getCampaignItem').mockResolvedValue(item as never);
    const panel = show({ campaignId: 'k1', data: { ...gear, inventory: [{ name: 'Ring of Jumping', libraryItemId: 'i1' }, { name: 'Dagger' }] } });
    open('Ring of Jumping');
    expect(await within(panel).findByText('Requires attunement by a wizard.')).toBeInTheDocument();
    open('Dagger');
    expect(within(panel).getByText(/finesse, light, thrown/)).toBeInTheDocument();
    vi.restoreAllMocks();
  });

  it('says Not attuned on the closed row of a worn item that needs it', () => {
    const panel = show({ data: { ...gear, inventory: [{ name: 'Cloak of Elvenkind', equippable: true, equipped: true, requiresAttunement: true }] } });
    expect(panel.textContent).toContain('Not attuned');
  });

  it('puts a heart after a healing potion\'s dice', () => {
    show({ data: { ...gear, inventory: [{ name: 'Potion of Healing', useRoll: '2d4+2', heals: true, consumable: true }] } });
    expect(screen.getByRole('img', { name: 'Healing' })).toBeTruthy();
  });

  it('keeps five equal coin tiles, electrum too, and stacks them for a large sum', () => {
    const live = fake();
    const panel = show({ live, data: { ...gear, currency: { pp: 0, gp: 98765, ep: 0, sp: 8, cp: 4 } } });
    expect(button('Change electrum coins, 0 now')).toBeTruthy();
    expect(panel.querySelector('[data-purse="stacked"]')!.children).toHaveLength(5);
    expect(button('Change gold coins, 98765 now').textContent).toContain('98.765');
  });

  it('adds and spends coins in two steps, never more than are held', () => {
    const live = fake();
    show({ live });
    fireEvent.click(button('Change gold coins, 15 now'));
    // The amount sits in the dark well (bogen-offen/3-inventar, panel 4).
    expect(screen.getByRole('textbox', { name: 'gold coins' }).closest('.bg-surface-dark')).toBeTruthy();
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

  describe('while the list changes under it', () => {
    const daggers = [{ name: 'Dagger', quantity: 1, notes: 'the old one' }, { name: 'Dagger', quantity: 1, notes: 'the silvered one' }, { name: 'Javelin', quantity: 5 }];
    /** The tab, and a way to show it another inventory as a save elsewhere does. */
    const shown = (live: SheetLive, inventory: object[]) => {
      const client = new QueryClient();
      const page = (rows: object[]) => <QueryClientProvider client={client}><Sheet character={character({ ...gear, inventory: rows }, { campaignId: null })} live={live} trackEncumbrance /></QueryClientProvider>;
      const { rerender } = render(page(inventory));
      fireEvent.click(screen.getByRole('tab', { name: 'Inventory' }));
      return (rows: object[]) => rerender(page(rows));
    };
    const rows = () => fake({ addItems: vi.fn(async () => true), changeItem: vi.fn(async () => true), removeItem: vi.fn(async () => true) });
    const seen = { row: daggers[0], twice: true };

    it('removes and edits the row its menu opened on, not the one that stands there now', async () => {
      const live = rows();
      const elsewhere = shown(live, daggers);
      fireEvent.contextMenu(screen.getAllByRole('button', { name: 'Dagger' })[0]);
      elsewhere(daggers.slice(1));
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }));
      fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }));
      expect(live.removeItem).toHaveBeenCalledWith(0, 'Dagger', seen);
    });

    it('sets the quantity of the row the select opened on', () => {
      const live = rows();
      const elsewhere = shown(live, [{ ...daggers[0], quantity: 2 }, daggers[2]]);
      fireEvent.click(screen.getByRole('combobox', { name: 'Quantity of Dagger' }));
      elsewhere([daggers[2]]);
      fireEvent.click(screen.getByRole('option', { name: '4' }));
      expect(live.setItemQuantity).toHaveBeenCalledWith(0, 'Dagger', 4, { row: { ...daggers[0], quantity: 2 }, twice: false });
    });

    it('puts the row the Place select opened on in its place', () => {
      const live = rows();
      const [plain, silvered] = [{ name: 'Longsword', equippable: true }, { name: 'Longsword', equippable: true, notes: 'silvered' }];
      const elsewhere = shown(live, [plain, silvered]);
      open('Longsword');
      fireEvent.click(screen.getByRole('combobox', { name: 'Place of Longsword' }));
      elsewhere([silvered]);
      fireEvent.click(screen.getByRole('option', { name: 'Main hand' }));
      expect(live.pickEquipment).toHaveBeenCalledWith('main', null, expect.objectContaining({ index: 0, name: 'Longsword', seen: { row: plain, twice: true } }));
    });

    it('keeps the row a question was asked about until it is answered', () => {
      const live = { ...rows(), equipSlots: 'suggest' } as unknown as SheetLive;
      const [old, silvered] = [{ name: 'Longsword', notes: 'old' }, { name: 'Longsword', notes: 'silvered' }];
      const shield = { name: 'Shield', equipped: true, hand: 'off' };
      const elsewhere = shown(live, [{ name: 'Torch' }, old, silvered, shield]);
      open('Longsword');
      choose('Place of Longsword', 'Main hand, 2 hands');
      expect(live.pickEquipment).not.toHaveBeenCalled();
      elsewhere([old, silvered, shield]);
      fireEvent.click(button('Take off Shield'));
      expect(live.pickEquipment).toHaveBeenCalledWith('main', null, { index: 1, name: 'Longsword', grip: 2, seen: { row: old, twice: true } }, true);
    });

    it('moves the open mark with its row once one above it is removed, and leaves it for one below', async () => {
      const list = [{ name: 'Bell' }, { name: 'Chalk' }, { name: 'Lamp' }];
      const removeRow = async (name: string) => {
        fireEvent.contextMenu(screen.getByRole('button', { name }));
        fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }));
        await act(async () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' })); });
      };
      const openNow = () => screen.getAllByRole('button', { expanded: true }).map((b) => b.textContent);
      const elsewhere = shown(rows(), list);
      open('Chalk');
      await removeRow('Bell');
      elsewhere(list.slice(1));
      expect(openNow()).toEqual(['Chalk']);
      await removeRow('Lamp');
      elsewhere(list.slice(1, 2));
      expect(openNow()).toEqual(['Chalk']);
    });

    it('leaves the open mark where the removal was refused', async () => {
      const live = { ...rows(), removeItem: vi.fn(async () => false) } as unknown as SheetLive;
      shown(live, [{ name: 'Bell' }, { name: 'Chalk' }]);
      open('Chalk');
      fireEvent.contextMenu(screen.getByRole('button', { name: 'Bell' }));
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }));
      await act(async () => { fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' })); });
      expect(screen.getAllByRole('button', { expanded: true }).map((b) => b.textContent)).toEqual(['Chalk']);
    });
  });
});
