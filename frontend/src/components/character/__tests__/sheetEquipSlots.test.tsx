// Added for Mistwarden on 2026-12-14.
/**
 * The sheet's Equipment block over the real useSheetActions: each place's pick as it is saved, the Equipment slots rule
 * (Auto takes off and says so, Suggest asks in the row, by hand only warns), older sheets, readers, and a save repeated
 * after another client's.
 */
import { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Character } from '@/types';
import type { FifthEditionCharacterData, FifthEditionInventoryItem } from '@/types/game-systems/fifthEdition';
import { chooseOption, nativeSelect, optionLabels, optionValues } from '@/test/select';
import { EquipmentPlaces } from '@/components/character-sheets/fifth-edition/components/EquipmentPlaces';
import type { SheetLive } from '@/components/character-sheets/fifth-edition/sheetLive';
import { useGameStore } from '@/stores/gameStore';
import { useSheetActions } from '../useSheetActions';

const mocks = vi.hoisted(() => ({ getCharacter: vi.fn(), updateCharacter: vi.fn() }));
vi.mock('@/services/api', () => ({ api: mocks, default: mocks }));

const score = { score: 10, modifier: 0 };
let stored: FifthEditionCharacterData;
const ALL = { armor: 'All armor, shields', weapons: 'Simple weapons, martial weapons' };

function Sheet({ equipSlots, reader, isGm = false, campaign = true, proficiencies = ALL }: { equipSlots?: string; reader?: boolean; isGm?: boolean; campaign?: boolean; proficiencies?: typeof ALL }) {
  const [character, setCharacter] = useState(() => ({ id: 'c1', userId: 'u', campaignId: campaign ? 'camp' : null, updatedAt: 'v1', data: stored }) as unknown as Character);
  const { sheetProps, sheetProblem } = useSheetActions({ character, setCharacter, canEdit: !reader, isGm, campaign: (campaign ? { id: 'camp', automation: { equipSlots } } : null) as never });
  return (
    <>
      <EquipmentPlaces inventory={(character.data as FifthEditionCharacterData).inventory} proficiencies={proficiencies} live={sheetProps.live} />
      <p>{sheetProblem}</p>
    </>
  );
}

const show = (inventory: FifthEditionInventoryItem[], props: Parameters<typeof Sheet>[0] = {}) => {
  stored = {
    characterName: 'Test', class: 'Fighter', level: 3, race: 'Human', proficiencyBonus: 2,
    stats: { strength: score, dexterity: score, constitution: score, intelligence: score, wisdom: score, charisma: score }, hp: { maximum: 20, current: 20, temporary: 0 }, inventory,
  };
  return render(<Sheet {...props} />);
};
const place = (name: string) => screen.getByRole('combobox', { name });
const places = () => screen.getAllByRole('combobox').map((box) => box.getAttribute('aria-label'));
/** What each place shows as chosen: its option's words. */
const chosen = (name: string) => { const select = nativeSelect(place(name)); return select.options[select.selectedIndex].text; };
const saved = async (times = 1) => { await waitFor(() => expect(mocks.updateCharacter).toHaveBeenCalledTimes(times)); await act(async () => {}); };
const row = (name: string) => stored.inventory!.find((item) => item.name === name)!;

beforeEach(() => {
  mocks.getCharacter.mockReset().mockImplementation(async () => ({ character: { id: 'c1', data: stored, updatedAt: 'v1' } }));
  mocks.updateCharacter.mockReset().mockImplementation(async (_id: string, body: { data: FifthEditionCharacterData }) => {
    stored = body.data;
    return { character: { id: 'c1', data: stored, updatedAt: 'v2' } };
  });
});

const PACK: FifthEditionInventoryItem[] = [
  { name: 'Shield' }, { name: 'Longsword' }, { name: 'Greatsword' }, { name: 'Dagger', quantity: 2 }, { name: 'Plate Armor' }, { name: 'Chain Mail' },
  { name: 'Ring of Protection', requiresAttunement: true }, { name: 'Boots of Elvenkind', equippable: true }, { name: 'Rope' },
];

describe('the places and their menus', () => {
  it('one select a place, each named, with one free place under Attuned and Also worn', () => {
    show(PACK);
    expect(places()).toEqual(['Armor', 'Main hand', 'Off-hand', 'Attuned, place 1', 'Also worn, place 1']);
    expect(screen.getAllByText('Free place')).toHaveLength(2);
    expect(screen.getByText('0 of 3')).toBeInTheDocument();
  });

  it('lists Nothing first, then what fits, A to Z; a versatile weapon once per grip in the main hand only', () => {
    show(PACK);
    expect(optionLabels(place('Armor'))).toEqual(['Nothing', 'Chain Mail', 'Plate Armor']);
    expect(optionLabels(place('Main hand'))).toEqual(['Nothing', 'Dagger', 'Greatsword', 'Longsword', 'Longsword, 2 hands']);
    expect(optionLabels(place('Off-hand'))).toEqual(['Nothing', 'Dagger', 'Longsword', 'Shield']);
    expect(optionLabels(place('Attuned, place 1'))).toEqual(['Nothing', 'Ring of Protection']);
    // An item that asks for attunement may be worn without it.
    expect(optionLabels(place('Also worn, place 1'))).toEqual(['Nothing', 'Boots of Elvenkind', 'Ring of Protection']);
  });

  it('shows what each gives: the dice of the grip with the damage type, an AC', () => {
    show(PACK);
    fireEvent.click(place('Main hand'));
    const given = (name: string) => screen.getByRole('option', { name }).textContent;
    expect(given('Longsword')).toBe('Longsword1d8');
    expect(given('Longsword, 2 hands')).toBe('Longsword, 2 hands1d10');
    fireEvent.click(place('Off-hand'));
    expect(given('Shield')).toBe('ShieldAC +2');
  });

  it('holds one of its own options in every state, so Nothing is always a change', () => {
    show([
      { name: 'Plate Armor', equipped: true }, { name: 'Chain Mail', equipped: true }, { name: 'Dagger', quantity: 2, equipped: true, hand: 'each' }, { name: 'Dagger', equipped: true },
      { name: 'Ring of Protection', requiresAttunement: true, attuned: true }, { name: 'Boots of Elvenkind', equipped: true },
    ]);
    expect(Object.fromEntries(places().map((name) => [name, chosen(name!)]))).toEqual({
      Armor: 'Plate Armor', 'Armor 2': 'Chain Mail', 'Main hand': 'Dagger', 'Off-hand': 'Dagger', 'Also held': 'Dagger',
      'Attuned, place 1': 'Ring of Protection', 'Attuned, place 2': 'Nothing', 'Also worn, place 1': 'Boots of Elvenkind', 'Also worn, place 2': 'Nothing',
    });
    expect(nativeSelect(place('Main hand')).value).toBe('2');
    expect(nativeSelect(place('Also held')).value).toBe('3');
  });

  it('attunes a fourth item only where an effect of the table allows it', async () => {
    const rings = [1, 2, 3, 4].map((n) => ({ name: `Ring ${n}`, requiresAttunement: true, attuned: n < 4 }));
    const { unmount } = show(rings);
    chooseOption(place('Attuned, place 4'), '3');
    expect(await screen.findByText(/^Attuned to 3 items already/)).toBeInTheDocument();
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    unmount();
    const boon = { name: 'Boon', source: { kind: 'manual', name: 'Boon' }, modifiers: [{ kind: 'bonus', target: 'attunementMax', amount: 1 }] };
    useGameStore.setState({ effects: [{ id: 'e1', targetCharacterId: 'c1', effect: boon }] as never });
    show(rings);
    chooseOption(place('Attuned, place 4'), '3');
    await saved();
    expect(row('Ring 4').attuned).toBe(true);
    useGameStore.setState({ effects: [] });
  });

  it('lets the DM take off an item a curse holds, and nobody else', async () => {
    const bound: FifthEditionInventoryItem[] = [{ name: 'Plate Armor', equipped: true, attuned: true, curse: { text: 'Kept on', bindsAttunement: true, bindsWearing: true } }];
    const { unmount } = show(bound);
    chooseOption(place('Armor'), '');
    expect(await screen.findByText(/^Plate Armor is cursed/)).toBeInTheDocument();
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    unmount();
    show(bound, { isGm: true });
    chooseOption(place('Armor'), '');
    await saved();
    expect(row('Plate Armor').equipped).toBe(false);
  });

  it('tells two rows of one name apart', async () => {
    show([{ name: 'Dagger', notes: 'plain' }, { name: 'Dagger', notes: 'silvered' }]);
    chooseOption(place('Main hand'), '1');
    await saved();
    expect(stored.inventory!.map((item) => !!item.equipped)).toEqual([false, true]);
  });
});

describe('a pick in each place, saved', () => {
  it('puts on armor and takes it off', async () => {
    show(PACK);
    chooseOption(place('Armor'), 'Plate Armor');
    await saved();
    expect(row('Plate Armor').equipped).toBe(true);
    expect(place('Armor')).toHaveTextContent('Plate ArmorArmorAC 18');
    // The place's own pick replaces, with nothing to ask.
    chooseOption(place('Armor'), 'Chain Mail');
    await saved(2);
    expect([row('Plate Armor').equipped, row('Chain Mail').equipped]).toEqual([false, true]);
    chooseOption(place('Armor'), 'Nothing');
    await saved(3);
    expect(row('Chain Mail').equipped).toBe(false);
  });

  it('holds a weapon in one hand, then in both, and says so in the off hand', async () => {
    show(PACK);
    chooseOption(place('Main hand'), 'Longsword');
    await saved();
    expect(row('Longsword')).toMatchObject({ equipped: true, hand: 'main', hands: 1 });
    chooseOption(place('Main hand'), 'Longsword, 2 hands');
    await saved(2);
    expect(row('Longsword')).toMatchObject({ equipped: true, hand: 'main', hands: 2 });
    expect(place('Main hand')).toHaveTextContent('LongswordMain hand1d10');
    expect(place('Off-hand')).toHaveTextContent('NothingOff-handBoth hands in use');
    expect(chosen('Main hand')).toBe('Longsword, 2 hands');
    chooseOption(place('Main hand'), 'Longsword');
    await saved(3);
    expect(chosen('Main hand')).toBe('Longsword');
  });

  it('holds one of two daggers in each hand, and empties one hand alone', async () => {
    show(PACK);
    chooseOption(place('Main hand'), 'Dagger');
    await saved();
    chooseOption(place('Off-hand'), 'Dagger');
    await saved(2);
    expect(row('Dagger')).toMatchObject({ equipped: true, hand: 'each' });
    chooseOption(place('Main hand'), 'Nothing');
    await saved(3);
    expect([chosen('Main hand'), chosen('Off-hand')]).toEqual(['Nothing', 'Dagger']);
  });

  it('attunes an item, which wears it too, and gives the list its next free place', async () => {
    show(PACK);
    chooseOption(place('Attuned, place 1'), 'Ring of Protection');
    await saved();
    expect(row('Ring of Protection')).toMatchObject({ attuned: true, equipped: true });
    expect(place('Attuned, place 1')).toHaveTextContent('Ring of ProtectionWornAC +1');
    expect(place('Attuned, place 2')).toHaveTextContent('NothingFree place');
    chooseOption(place('Attuned, place 1'), 'Nothing');
    await saved(2);
    expect(row('Ring of Protection')).toMatchObject({ attuned: false, equipped: false });
  });

  it('wears anything else, and takes it off', async () => {
    show(PACK);
    chooseOption(place('Also worn, place 1'), 'Boots of Elvenkind');
    await saved();
    expect(row('Boots of Elvenkind').equipped).toBe(true);
    chooseOption(place('Also worn, place 1'), 'Nothing');
    await saved(2);
    expect(row('Boots of Elvenkind').equipped).toBe(false);
  });

  it('says where an attuned item is, and which worn one waits for its attunement', () => {
    const asks = { requiresAttunement: true };
    show([
      { name: 'Flame Tongue (longsword)', ...asks, attuned: true, equipped: true }, { name: 'Dagger of Venom', ...asks, attuned: true },
      { name: 'Ring of Warmth', ...asks, attuned: true }, { name: 'Cloak of Protection', ...asks, equipped: true },
    ]);
    expect(place('Attuned, place 1')).toHaveTextContent(/Held/);
    expect(place('Attuned, place 2')).toHaveTextContent(/Not held/);
    expect(place('Attuned, place 3')).toHaveTextContent(/Not worn/);
    expect(place('Also worn, place 1')).toHaveTextContent('Cloak of ProtectionNot attunedAC +1');
  });
});

describe('Equipment slots at Auto', () => {
  it('takes the shield off for the greatsword and says so until the next pick', async () => {
    show([{ name: 'Shield', equipped: true }, { name: 'Greatsword' }], { equipSlots: 'auto' });
    chooseOption(place('Main hand'), 'Greatsword');
    expect(await screen.findByText('Shield taken off: Greatsword needs both hands')).toHaveAttribute('role', 'status');
    expect(stored.inventory).toEqual([{ name: 'Shield', equipped: false }, { name: 'Greatsword', equipped: true, hand: 'main' }]);
    chooseOption(place('Main hand'), 'Nothing');
    await saved(2);
    expect(screen.queryByText(/taken off/)).toBeNull();
  });

  it('takes every other armor off an older sheet', async () => {
    show([{ name: 'Plate Armor', equipped: true }, { name: 'Chain Mail', equipped: true }, { name: 'Leather' }], { equipSlots: 'auto' });
    chooseOption(place('Armor'), 'Leather');
    expect(await screen.findByText('Chain Mail taken off: only one armor can be worn')).toBeInTheDocument();
    expect(stored.inventory!.map((item) => !!item.equipped)).toEqual([false, false, true]);
  });
});

describe('Equipment slots at Suggest', () => {
  const inventory = [{ name: 'Shield', equipped: true }, { name: 'Greatsword' }, { name: 'Longsword' }];
  it('asks in the row and saves nothing before the answer', async () => {
    show(inventory, { equipSlots: 'suggest' });
    chooseOption(place('Main hand'), 'Greatsword');
    const ask = screen.getByRole('group', { name: 'Main hand: Greatsword' });
    expect(within(ask).getByText('Greatsword needs both hands. Take off the Shield?')).toBeInTheDocument();
    expect(place('Main hand').closest('li')).toContainElement(ask);
    expect(place('Main hand')).toHaveTextContent('Nothing');
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    fireEvent.click(within(ask).getByRole('button', { name: 'Take off' }));
    expect(place('Main hand')).toHaveFocus();
    await saved();
    expect([row('Shield').equipped, row('Greatsword').equipped]).toEqual([false, true]);
    expect(screen.queryByText(/Take off the Shield/)).toBeNull();
  });

  it('keeps the row it asks about until the answer, whatever moves in the list meanwhile', () => {
    const pickEquipment = vi.fn();
    const live = { pickEquipment, equipSlots: 'suggest' } as unknown as SheetLive;
    const held: FifthEditionInventoryItem = { name: 'Longsword', equipped: true, hand: 'main', hands: 1 };
    const [plain, silvered]: FifthEditionInventoryItem[] = [{ name: 'Greatsword', notes: 'plain' }, { name: 'Greatsword', notes: 'silvered' }];
    const shield: FifthEditionInventoryItem = { name: 'Shield', equipped: true, hand: 'off' };
    const block = (rows: FifthEditionInventoryItem[]) => <EquipmentPlaces inventory={rows} proficiencies={ALL} live={live} />;
    const { rerender } = render(block([{ name: 'Torch' }, held, plain, silvered, shield]));
    chooseOption(place('Main hand'), 'Greatsword');
    expect(pickEquipment).not.toHaveBeenCalled();
    rerender(block([held, plain, silvered, shield]));
    fireEvent.click(screen.getByRole('button', { name: 'Take off' }));
    expect(pickEquipment).toHaveBeenCalledWith('main', { index: 1, name: 'Longsword', seen: { row: held, twice: false } }, { index: 2, name: 'Greatsword', seen: { row: plain, twice: true } }, true);
  });

  it('Cancel leaves all as it was, the menu too, and the same pick asks again; what fits needs no question', async () => {
    show(inventory, { equipSlots: 'suggest' });
    chooseOption(place('Main hand'), 'Greatsword');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(place('Main hand')).toHaveFocus();
    expect(chosen('Main hand')).toBe('Nothing');
    expect(place('Main hand')).toHaveValue('');
    chooseOption(place('Main hand'), 'Greatsword');
    expect(screen.getByRole('button', { name: 'Take off' })).toBeInTheDocument();
    chooseOption(place('Main hand'), 'Longsword');
    expect(screen.queryByRole('button', { name: 'Take off' })).toBeNull();
    await saved();
    expect([row('Shield').equipped, row('Longsword').equipped]).toEqual([true, true]);
  });

  it('asks for one hand where a versatile weapon only changes its grip', async () => {
    show([{ name: 'Longsword', equipped: true, hands: 2 }, { name: 'Shield' }], { equipSlots: 'suggest' });
    chooseOption(place('Off-hand'), 'Shield');
    expect(screen.getByText('Shield needs a free hand. Hold the Longsword in one hand?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'One hand' }));
    await saved();
    expect(row('Longsword')).toMatchObject({ equipped: true, hands: 1 });
    expect(row('Shield').equipped).toBe(true);
  });
});

describe('the grip and the items past it, in words', () => {
  const past = [{ name: 'Longsword', equipped: true, hands: 2 as const }, { name: 'Club', equipped: true }, { name: 'Handaxe', equipped: true }, { name: 'Shield' }];
  it('Auto says the longsword is held in one hand', async () => {
    show([{ name: 'Longsword', equipped: true, hands: 2 }, { name: 'Shield' }], { equipSlots: 'auto' });
    chooseOption(place('Off-hand'), 'Shield');
    expect(await screen.findByText('Longsword held in one hand: Shield needs a free hand')).toHaveAttribute('role', 'status');
    expect(row('Longsword')).toMatchObject({ equipped: true, hands: 1 });
  });
  it('Suggest asks for both at once, and Take off does both', async () => {
    show(past, { equipSlots: 'suggest' });
    chooseOption(place('Off-hand'), 'Shield');
    expect(screen.getByText('Shield needs a free hand. Take off the Handaxe and hold the Longsword in one hand?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Take off' }));
    await saved();
    expect(stored.inventory!.map((item) => !!item.equipped)).toEqual([true, false, false, true]);
    expect(row('Longsword').hands).toBe(1);
  });
});

describe('Equipment slots by hand', () => {
  it('saves at once, refuses nothing, and warns on the row and beside the title', async () => {
    show([{ name: 'Shield', equipped: true }, { name: 'Greatsword' }], { equipSlots: 'manual' });
    chooseOption(place('Main hand'), 'Greatsword');
    await saved();
    expect([row('Shield').equipped, row('Greatsword').equipped]).toEqual([true, true]);
    expect(screen.queryByRole('button', { name: 'Take off' })).toBeNull();
    expect(screen.getByText('Three hands in use').closest('[role=status]')).not.toBeNull();
    // The other hand's item is the one too many (approved image A-7), its words in a tooltip that opens no menu.
    const badge = screen.getByRole('img', { name: 'Three hands in use' });
    expect(badge.closest('li')).toContainElement(place('Off-hand'));
    expect(badge.closest('button')).toBeNull();
    fireEvent.click(badge);
    expect(screen.getByRole('tooltip').textContent).toBe('Three hands in use.\nFine if your DM allows it.');
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

describe('warnings', () => {
  it('no proficiency: today\'s words on the row, one pill for two items', () => {
    show([{ name: 'Ring Mail', equipped: true }, { name: 'Longbow', equipped: true }], { proficiencies: { armor: 'None', weapons: 'Daggers' } });
    expect(screen.getByText('No proficiency')).toBeInTheDocument();
    const badges = screen.getAllByRole('img', { name: 'Not proficient' });
    expect(badges).toHaveLength(2);
    fireEvent.click(badges[0]);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Not proficient. Fine if your DM allows it.');
  });
  it('several kinds are counted, and every one is in the badge', () => {
    show([{ name: 'Ring Mail', equipped: true }, { name: 'Chain Mail', equipped: true }], { proficiencies: { armor: 'None', weapons: '' } });
    expect(screen.getByText('2 warnings')).toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: 'Not proficient, Two armors equipped' })).toHaveLength(2);
  });
  it('none where all fits', () => {
    show([{ name: 'Ring Mail', equipped: true }]);
    expect(document.querySelector('[data-equip-warning], [data-equip-badge]')).toBeNull();
  });
});

describe('the attunement limit', () => {
  const RINGS = [1, 2, 3, 4].map((n): FifthEditionInventoryItem => ({ name: `Ring ${n}`, requiresAttunement: true, attuned: true, equipped: true }));
  it('past three is one more warning in the pill, with the count, and refuses nothing', () => {
    show(RINGS);
    expect(screen.getAllByRole('status').map((el) => el.textContent)).toContain('4 of 3 attuned');
    expect(screen.getByText('4 of 3')).toBeInTheDocument();
    expect(screen.getByText('Limit reached')).toBeInTheDocument();
  });
  it('at three there is none', () => {
    show(RINGS.slice(0, 3));
    expect(screen.queryByText(/attuned$/)).toBeNull();
  });
  it('counts with the other warnings', () => {
    show([...RINGS, { name: 'Plate Armor', equipped: true }], { proficiencies: { armor: 'Light armor', weapons: '' } });
    expect(screen.getAllByRole('status').map((el) => el.textContent)).toContain('2 warnings');
  });
});

describe('wands, rods and staves in the Attuned group', () => {
  const WAND: FifthEditionInventoryItem = { name: 'Wand of Magic Missiles', kind: 'wand', requiresAttunement: true, attuned: true, equipped: true, charges: { max: 7, used: 2, recharge: 'long' } };
  it('are in use or not, never worn', () => {
    show([WAND, { name: 'Staff of the Python', kind: 'staff', requiresAttunement: true, attuned: true }, { name: 'Ring of Protection', requiresAttunement: true, attuned: true, equipped: true }]);
    expect(place('Attuned, place 1')).toHaveTextContent(/In use/);
    expect(place('Attuned, place 2')).toHaveTextContent(/Not in use/);
    expect(place('Attuned, place 3')).toHaveTextContent(/Worn/);
    expect(screen.queryByText('Not worn')).toBeNull();
  });
});

describe('older sheets', () => {
  it('a second armor has its own row, and Nothing takes it off', async () => {
    show([{ name: 'Plate Armor', equipped: true }, { name: 'Chain Mail', equipped: true }]);
    expect(place('Armor 2')).toHaveTextContent('Chain MailArmorAC 16');
    chooseOption(place('Armor 2'), 'Nothing');
    await saved();
    expect(stored.inventory!.map((item) => !!item.equipped)).toEqual([true, false]);
    expect(screen.queryByRole('combobox', { name: 'Armor 2' })).toBeNull();
    // Its row is gone: the focus stays at its place in the block.
    expect(place('Main hand')).toHaveFocus();
  });

  it('items held past two hands have rows of their own with Nothing alone, and take off only themselves', async () => {
    show([{ name: 'Longsword', equipped: true }, { name: 'Shield', equipped: true }, { name: 'Dagger', equipped: true }, { name: 'Mace', equipped: true }]);
    expect(places().slice(1, 5)).toEqual(['Main hand', 'Off-hand', 'Also held', 'Also held 2']);
    expect(optionLabels(place('Also held'))).toEqual(['Nothing', 'Dagger']);
    chooseOption(place('Also held'), 'Nothing');
    await saved();
    expect(stored.inventory!.map((item) => !!item.equipped)).toEqual([true, true, false, true]);
  });

  it('a hand emptied while a third item is held keeps that item', async () => {
    show([{ name: 'Longsword', equipped: true }, { name: 'Shield', equipped: true }, { name: 'Dagger', equipped: true }]);
    chooseOption(place('Main hand'), 'Nothing');
    await saved();
    expect(stored.inventory!.map((item) => !!item.equipped)).toEqual([false, true, true]);
    expect(chosen('Main hand')).toBe('Dagger');
  });
});

describe('who sees what', () => {
  it('a reader sees what is in use, no menu and no free place', () => {
    show([{ name: 'Longsword', equipped: true }, { name: 'Ring of Protection', requiresAttunement: true, attuned: true, equipped: true }, { name: 'Shield' }], { reader: true });
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['LongswordMain hand1d8', 'Ring of ProtectionWornAC +1']);
    expect(screen.queryByText('Nothing')).toBeNull();
    expect(screen.queryByText('Also worn')).toBeNull();
  });
  it('a reader sees no block where nothing is worn', () => {
    show([{ name: 'Rope' }], { reader: true });
    expect(screen.queryByText('Equipment')).toBeNull();
  });
  it('works without a campaign, for rows typed by hand: the rule asks, as everywhere it is not set', async () => {
    show([{ name: 'Shield', equipped: true }, { name: 'Greatsword' }], { campaign: false });
    chooseOption(place('Main hand'), 'Greatsword');
    fireEvent.click(screen.getByRole('button', { name: 'Take off' }));
    await saved();
    expect([row('Shield').equipped, row('Greatsword').equipped]).toEqual([false, true]);
  });
});

describe('a save another client got ahead of (409)', () => {
  it('applies the same pick again to what is stored now, once', async () => {
    show([{ name: 'Longsword', equipped: true }, { name: 'Shield', equipped: true }, { name: 'Dagger', equipped: true }]);
    mocks.updateCharacter.mockImplementationOnce(async (_id: string, body: { data: FifthEditionCharacterData }) => {
      // The first try had gone through, with a change of somebody else's on top.
      stored = { ...body.data, inventory: [...body.data.inventory!, { name: 'Torch' }] };
      throw Object.assign(new Error('conflict'), { response: { status: 409 } });
    });
    chooseOption(place('Main hand'), 'Nothing');
    await saved(2);
    // The dagger slid into the freed hand on the first try: the second leaves it there.
    expect(stored.inventory!.map((item) => [item.name, !!item.equipped])).toEqual([['Longsword', false], ['Shield', true], ['Dagger', true], ['Torch', false]]);
  });
  it('says so where the row is another one by now', async () => {
    show(PACK);
    mocks.getCharacter.mockImplementation(async () => ({ character: { id: 'c1', data: { ...stored, inventory: [{ name: 'Torch' }] }, updatedAt: 'v9' } }));
    chooseOption(place('Armor'), 'Plate Armor');
    expect(await screen.findByText(/The inventory changed meanwhile/)).toBeInTheDocument();
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
  });
});

describe('by keyboard', () => {
  it('opens, finds by letter, picks, and the focus stays on the row', async () => {
    show(PACK);
    place('Main hand').focus();
    await userEvent.keyboard('{Enter}l{Enter}');
    expect(place('Main hand')).toHaveFocus();
    await saved();
    expect(row('Longsword')).toMatchObject({ equipped: true, hand: 'main' });
    await userEvent.keyboard('{ArrowDown}{Home}{Enter}');
    await saved(2);
    expect(row('Longsword').equipped).toBe(false);
    expect(place('Main hand')).toHaveFocus();
  });
  it('follows an item that takes an earlier place: the attuned ones stand in the inventory\'s order', async () => {
    show([{ name: 'Ring of Protection', requiresAttunement: true }, { name: 'Cloak of Protection', requiresAttunement: true, attuned: true, equipped: true }]);
    place('Attuned, place 2').focus();
    await userEvent.keyboard('{Enter}r{Enter}');
    await saved();
    expect(place('Attuned, place 1')).toHaveTextContent('Ring of Protection');
    expect(place('Attuned, place 1')).toHaveFocus();
    expect(optionValues(place('Attuned, place 1'))).toEqual(['', '0']);
  });
});

describe('a second copy of an attuned item', () => {
  const RINGS: FifthEditionInventoryItem[] = [{ name: 'Ring of Protection', requiresAttunement: true, attuned: true, equipped: true }, { name: 'Ring of Protection', requiresAttunement: true }];
  const attuneSecond = () => chooseOption(place('Attuned, place 2'), 'Ring of Protection');

  it('is refused to a player with the reason, nothing saved', async () => {
    show(RINGS);
    attuneSecond();
    expect(await screen.findByText(/Already attuned to Ring of Protection/)).toBeInTheDocument();
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
  });

  it('is attuned by the DM', async () => {
    show(RINGS, { isGm: true });
    attuneSecond();
    await saved();
    expect(stored.inventory!.map((item) => item.attuned)).toEqual([true, true]);
  });
});
