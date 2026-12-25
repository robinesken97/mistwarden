// Added for Mistwarden on 2026-12-14.
/**
 * Putting on and taking off from the sheet's Inventory tab over the real useSheetActions: each pick as it is saved, the
 * Equipment slots rule (Auto takes off and says so, Suggest asks at the foot, by hand only warns), older sheets, readers,
 * and a save repeated after another client's.
 */
import { useState } from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Character } from '@/types';
import type { FifthEditionCharacterData, FifthEditionInventoryItem } from '@/types/game-systems/fifthEdition';
import { nativeSelect, optionLabels } from '@/test/select';
import Sheet from '@/components/sheet/Sheet';
import { attune, openPlaces, openRow, placeBox, put, rowButton, rowText } from './equipOnSheet';
import { useGameStore } from '@/stores/gameStore';
import { useSheetActions } from '../useSheetActions';

const mocks = vi.hoisted(() => ({ getCharacter: vi.fn(), updateCharacter: vi.fn() }));
vi.mock('@/services/api', () => ({ api: mocks, default: mocks }));

const score = { score: 10, modifier: 0 };
let stored: FifthEditionCharacterData;
const ALL = { armor: 'All armor, shields', weapons: 'Simple weapons, martial weapons' };

function Harness({ equipSlots, reader, isGm = false, campaign = true, proficiencies = ALL }: { equipSlots?: string; reader?: boolean; isGm?: boolean; campaign?: boolean; proficiencies?: typeof ALL }) {
  const [character, setCharacter] = useState(() => ({ id: 'c1', userId: 'u', campaignId: campaign ? 'camp' : null, updatedAt: 'v1', data: stored }) as unknown as Character);
  const { sheetProps, sheetProblem } = useSheetActions({ character, setCharacter, canEdit: !reader, isGm, campaign: (campaign ? { id: 'camp', automation: { equipSlots } } : null) as never });
  return (
    <>
      <Sheet character={character} {...sheetProps} />
      <p>{sheetProblem}</p>
    </>
  );
}

const show = (inventory: FifthEditionInventoryItem[], props: Parameters<typeof Harness>[0] = {}) => {
  stored = {
    characterName: 'Test', class: 'Fighter', level: 3, race: 'Human', proficiencyBonus: 2,
    stats: { strength: score, dexterity: score, constitution: score, intelligence: score, wisdom: score, charisma: score }, hp: { maximum: 20, current: 20, temporary: 0 }, inventory,
    proficiencies: props.proficiencies ?? ALL,
  } as FifthEditionCharacterData;
  return openPlaces(<Harness {...props} />);
};
/** What the Place select of an item offers, and what it stands on. */
const offered = (item: string, at = 0) => { openRow(item, at); return optionLabels(placeBox(item)!); };
const chosen = (item: string, at = 0) => { openRow(item, at); const select = nativeSelect(placeBox(item)!); return select.options[select.selectedIndex].text; };
const close = (item: string, at = 0) => fireEvent.click(rowButton(item, at));
const equipped = () => stored.inventory!.map((item) => !!item.equipped);
const warned = () => screen.queryAllByRole('img', { name: /Fine if your DM allows it|attuned\./ }).map((el) => el.getAttribute('aria-label')!.replace(/^Warning: /, ''));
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

describe('where an item can be put', () => {
  it('offers the places the item fits, a versatile weapon once per grip in the main hand only', () => {
    show(PACK);
    expect(offered('Longsword')).toEqual(['Main hand', 'Main hand, 2 hands', 'Off hand', 'Not held']);
    close('Longsword');
    expect(offered('Greatsword')).toEqual(['Main hand', 'Not held']);
    close('Greatsword');
    expect(offered('Plate Armor')).toEqual(['Worn', 'Not worn']);
    close('Plate Armor');
    // An item that asks for attunement may be worn without it.
    expect(offered('Ring of Protection')).toEqual(['Worn', 'Not worn']);
    close('Ring of Protection');
    openRow('Rope');
    expect(placeBox('Rope')).toBeNull();
  });

  it('stands on the place the item is in', () => {
    show([
      { name: 'Plate Armor', equipped: true }, { name: 'Chain Mail', equipped: true }, { name: 'Longsword', equipped: true }, { name: 'Shield', equipped: true },
      { name: 'Dagger', equipped: true }, { name: 'Boots of Elvenkind', equipped: true }, { name: 'Rope Ladder' },
    ]);
    const at = (item: string) => { const value = chosen(item); close(item); return value; };
    expect(['Plate Armor', 'Chain Mail', 'Longsword', 'Shield', 'Dagger', 'Boots of Elvenkind'].map(at)).toEqual(['Worn', 'Worn', 'Main hand', 'Off hand', 'Also held', 'Worn']);
  });

  it('attunes a fourth item only where an effect of the table allows it', async () => {
    const rings = [1, 2, 3, 4].map((n) => ({ name: `Ring ${n}`, requiresAttunement: true, attuned: n < 4 }));
    const { unmount } = show(rings);
    attune('Ring 4');
    expect(await screen.findByText(/^Attuned to 3 items already/)).toBeInTheDocument();
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    unmount();
    const boon = { name: 'Boon', source: { kind: 'manual', name: 'Boon' }, modifiers: [{ kind: 'bonus', target: 'attunementMax', amount: 1 }] };
    useGameStore.setState({ effects: [{ id: 'e1', targetCharacterId: 'c1', effect: boon }] as never });
    show(rings);
    attune('Ring 4');
    await saved();
    expect(row('Ring 4').attuned).toBe(true);
    useGameStore.setState({ effects: [] });
  });

  it('lets the DM take off an item a curse holds, and nobody else', async () => {
    const bound: FifthEditionInventoryItem[] = [{ name: 'Plate Armor', equipped: true, attuned: true, curse: { text: 'Kept on', bindsAttunement: true, bindsWearing: true } }];
    const { unmount } = show(bound);
    put('Plate Armor', 'Not worn');
    expect(await screen.findByText(/^Plate Armor is cursed/)).toBeInTheDocument();
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    unmount();
    show(bound, { isGm: true });
    put('Plate Armor', 'Not worn');
    await saved();
    expect(row('Plate Armor').equipped).toBe(false);
  });

  it('tells two rows of one name apart', async () => {
    show([{ name: 'Dagger', notes: 'plain' }, { name: 'Dagger', notes: 'silvered' }]);
    put('Dagger', 'Main hand', 1);
    await saved();
    expect(equipped()).toEqual([false, true]);
  });
});

describe('a pick in each place, saved', () => {
  it('puts on armor, replaces it without asking, and takes it off', async () => {
    show(PACK);
    put('Plate Armor', 'Worn');
    await saved();
    expect(row('Plate Armor').equipped).toBe(true);
    expect(rowText('Plate Armor')).toContain('AC 18');
    put('Chain Mail', 'Worn');
    await saved(2);
    expect([row('Plate Armor').equipped, row('Chain Mail').equipped]).toEqual([false, true]);
    put('Chain Mail', 'Not worn');
    await saved(3);
    expect(row('Chain Mail').equipped).toBe(false);
  });

  it('holds a weapon in one hand, then in both', async () => {
    show(PACK);
    put('Longsword', 'Main hand');
    await saved();
    expect(row('Longsword')).toMatchObject({ equipped: true, hand: 'main', hands: 1 });
    put('Longsword', 'Main hand, 2 hands');
    await saved(2);
    expect(row('Longsword')).toMatchObject({ equipped: true, hand: 'main', hands: 2 });
    expect(chosen('Longsword')).toBe('Main hand, 2 hands');
    close('Longsword');
    expect(rowText('Longsword')).toContain('Main hand, 2 hands');
    put('Longsword', 'Main hand');
    await saved(3);
    expect(chosen('Longsword')).toBe('Main hand');
  });

  it('holds one of two daggers in each hand, says so, and empties one hand alone', async () => {
    show(PACK);
    put('Dagger', 'Main hand');
    await saved();
    put('Dagger', 'Off hand');
    await saved(2);
    expect(row('Dagger')).toMatchObject({ equipped: true, hand: 'each' });
    close('Dagger');
    expect(rowText('Dagger')).toContain('Each hand');
    put('Dagger', 'Not held');
    await saved(3);
    expect(chosen('Dagger')).toBe('Off hand');
  });

  it('attunes an item, which wears it too, and unattuning takes it off', async () => {
    show(PACK);
    attune('Ring of Protection');
    await saved();
    expect(row('Ring of Protection')).toMatchObject({ attuned: true, equipped: true });
    openRow('Ring of Protection');
    fireEvent.click(screen.getByRole('button', { name: 'Unattune Ring of Protection' }));
    await saved(2);
    expect(row('Ring of Protection')).toMatchObject({ attuned: false, equipped: false });
  });

  it('wears anything else, and takes it off', async () => {
    show(PACK);
    put('Boots of Elvenkind', 'Worn');
    await saved();
    expect(row('Boots of Elvenkind').equipped).toBe(true);
    put('Boots of Elvenkind', 'Not worn');
    await saved(2);
    expect(row('Boots of Elvenkind').equipped).toBe(false);
  });

  it('says where an attuned item is, and which worn one waits for its attunement', () => {
    const asks = { requiresAttunement: true };
    show([
      { name: 'Flame Tongue (longsword)', ...asks, attuned: true, equipped: true }, { name: 'Dagger of Venom', ...asks, attuned: true },
      { name: 'Ring of Warmth', ...asks, attuned: true }, { name: 'Cloak of Protection', ...asks, equipped: true },
    ]);
    // The held one stands under "Worn and held" too: its attuned row is the second.
    expect(rowText('Flame Tongue (longsword)', 1)).toContain('Held');
    expect(rowText('Dagger of Venom')).toContain('Not held');
    expect(rowText('Ring of Warmth')).toContain('Not worn');
    expect(rowText('Cloak of Protection')).toContain('Not attuned');
  });
});

describe('Equipment slots at Auto', () => {
  it('takes the shield off for the greatsword and says so until the next pick', async () => {
    show([{ name: 'Shield', equipped: true }, { name: 'Greatsword' }], { equipSlots: 'auto' });
    put('Greatsword', 'Main hand');
    expect(await screen.findByText('Shield taken off: Greatsword needs both hands')).toHaveAttribute('role', 'status');
    expect(stored.inventory).toEqual([{ name: 'Shield', equipped: false }, { name: 'Greatsword', equipped: true, hand: 'main' }]);
    put('Greatsword', 'Not held');
    await saved(2);
    expect(screen.queryByText(/taken off/)).toBeNull();
  });

  it('takes every other armor off an older sheet', async () => {
    show([{ name: 'Plate Armor', equipped: true }, { name: 'Chain Mail', equipped: true }, { name: 'Leather' }], { equipSlots: 'auto' });
    put('Leather', 'Worn');
    expect(await screen.findByText('Chain Mail taken off: only one armor can be worn')).toBeInTheDocument();
    expect(equipped()).toEqual([false, false, true]);
  });
});

describe('Equipment slots at Suggest', () => {
  const inventory = [{ name: 'Shield', equipped: true }, { name: 'Greatsword' }, { name: 'Longsword' }];
  const question = () => document.querySelector<HTMLElement>('[data-equip-confirm]');
  it('asks at the foot and saves nothing before the answer', async () => {
    show(inventory, { equipSlots: 'suggest' });
    put('Greatsword', 'Main hand');
    expect(within(question()!).getByRole('alert')).toHaveTextContent('Greatsword needs both hands');
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Take off Shield' }));
    await saved();
    expect([row('Shield').equipped, row('Greatsword').equipped]).toEqual([false, true]);
    expect(question()).toBeNull();
  });

  it('Cancel leaves all as it was, the menu too, and the same pick asks again; what fits needs no question', async () => {
    show(inventory, { equipSlots: 'suggest' });
    put('Greatsword', 'Main hand');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(chosen('Greatsword')).toBe('Not held');
    put('Greatsword', 'Main hand');
    expect(screen.getByRole('button', { name: 'Take off Shield' })).toBeInTheDocument();
    put('Longsword', 'Main hand');
    await saved();
    expect([row('Shield').equipped, row('Longsword').equipped]).toEqual([true, true]);
    expect(question()).toBeNull();
  });

  it('asks for one hand where a versatile weapon only changes its grip', async () => {
    show([{ name: 'Longsword', equipped: true, hands: 2 }, { name: 'Shield' }], { equipSlots: 'suggest' });
    put('Shield', 'Off hand');
    expect(question()).toHaveTextContent('Shield needs a free hand');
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
    put('Shield', 'Off hand');
    expect(await screen.findByText('Longsword held in one hand: Shield needs a free hand')).toHaveAttribute('role', 'status');
    expect(row('Longsword')).toMatchObject({ equipped: true, hands: 1 });
  });
  it('Suggest asks for both at once, and Take off does both', async () => {
    show(past, { equipSlots: 'suggest' });
    put('Shield', 'Off hand');
    fireEvent.click(screen.getByRole('button', { name: /^Take off / }));
    await saved();
    expect(stored.inventory!.map((item) => !!item.equipped)).toEqual([true, false, false, true]);
    expect(row('Longsword').hands).toBe(1);
  });
});

describe('Equipment slots by hand', () => {
  it('saves at once, refuses nothing, and warns on the row', async () => {
    show([{ name: 'Shield', equipped: true }, { name: 'Greatsword' }], { equipSlots: 'manual' });
    put('Greatsword', 'Main hand');
    await saved();
    expect([row('Shield').equipped, row('Greatsword').equipped]).toEqual([true, true]);
    expect(screen.queryByRole('button', { name: /^Take off/ })).toBeNull();
    // The other hand's item is the one too many.
    expect(warned()).toEqual(['Three hands in use. Fine if your DM allows it.']);
  });
});

describe('warnings', () => {
  it('says no proficiency on each item', () => {
    show([{ name: 'Ring Mail', equipped: true }, { name: 'Longbow', equipped: true }], { proficiencies: { armor: 'None', weapons: 'Daggers' } });
    expect(warned()).toHaveLength(2);
    expect(warned()[0]).toMatch(/^Not proficient\. Fine if your DM allows it\./);
  });
  it('says every kind on the row', () => {
    show([{ name: 'Ring Mail', equipped: true }, { name: 'Chain Mail', equipped: true }], { proficiencies: { armor: 'None', weapons: '' } });
    expect(warned()).toHaveLength(2);
    for (const words of warned()) expect(words).toMatch(/Not proficient.*Two armors equipped/);
  });
  it('none where all fits', () => {
    show([{ name: 'Ring Mail', equipped: true }]);
    expect(warned()).toEqual([]);
  });
});

describe('the attunement limit', () => {
  const RINGS = [1, 2, 3, 4].map((n): FifthEditionInventoryItem => ({ name: `Ring ${n}`, requiresAttunement: true, attuned: true, equipped: true }));
  it('past three is a warning with the count, and refuses nothing', () => {
    show(RINGS);
    expect(warned()).toEqual(['4 of 3 attuned.']);
    expect(screen.getByText('4 of 3')).toBeInTheDocument();
  });
  it('at three there is none, and attuning more says why not', () => {
    show([...RINGS.slice(0, 3), { name: 'Ring 4', requiresAttunement: true }]);
    expect(warned()).toEqual([]);
    fireEvent.click(screen.getByRole('combobox', { name: 'Attune an item' }));
    expect(screen.getByText('Limit reached.')).toBeInTheDocument();
  });
});

describe('wands, rods and staves among the attuned', () => {
  const WAND: FifthEditionInventoryItem = { name: 'Wand of Magic Missiles', kind: 'wand', requiresAttunement: true, attuned: true, equipped: true, charges: { max: 7, used: 2, recharge: 'long' } };
  it('are in use or not, never worn', () => {
    show([WAND, { name: 'Staff of the Python', kind: 'staff', requiresAttunement: true, attuned: true }, { name: 'Ring of Protection', requiresAttunement: true, attuned: true, equipped: true }]);
    expect(rowText('Wand of Magic Missiles')).toContain('In use');
    expect(rowText('Staff of the Python')).toContain('Not in use');
    expect(rowText('Ring of Protection')).toContain('Worn');
    expect(screen.queryByText('Not worn')).toBeNull();
  });
});

describe('older sheets', () => {
  it('a second armor can be taken off', async () => {
    show([{ name: 'Plate Armor', equipped: true }, { name: 'Chain Mail', equipped: true }]);
    put('Chain Mail', 'Not worn');
    await saved();
    expect(equipped()).toEqual([true, false]);
  });

  it('an item held past two hands takes off only itself', async () => {
    show([{ name: 'Longsword', equipped: true }, { name: 'Shield', equipped: true }, { name: 'Dagger', equipped: true }, { name: 'Mace', equipped: true }]);
    expect(offered('Dagger')).toContain('Also held');
    put('Dagger', 'Not held');
    await saved();
    expect(equipped()).toEqual([true, true, false, true]);
  });

  it('a hand emptied while a third item is held keeps that item', async () => {
    show([{ name: 'Longsword', equipped: true }, { name: 'Shield', equipped: true }, { name: 'Dagger', equipped: true }]);
    put('Longsword', 'Not held');
    await saved();
    expect(equipped()).toEqual([false, true, true]);
    expect(chosen('Dagger')).toBe('Main hand');
  });
});

describe('who sees what', () => {
  it('a reader sees what is in use and no way to change it', () => {
    show([{ name: 'Longsword', equipped: true }, { name: 'Ring of Protection', requiresAttunement: true, attuned: true, equipped: true }, { name: 'Shield' }], { reader: true });
    expect(rowText('Longsword')).toContain('Main hand');
    expect(rowText('Ring of Protection')).toContain('Worn');
    openRow('Longsword');
    expect(screen.queryByRole('combobox', { name: /^Place of|^Attune/ })).toBeNull();
  });
  it('works without a campaign, for rows typed by hand: the rule asks, as everywhere it is not set', async () => {
    show([{ name: 'Shield', equipped: true }, { name: 'Greatsword' }], { campaign: false });
    put('Greatsword', 'Main hand');
    fireEvent.click(screen.getByRole('button', { name: 'Take off Shield' }));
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
    put('Longsword', 'Not held');
    await saved(2);
    // The dagger slid into the freed hand on the first try: the second leaves it there.
    expect(stored.inventory!.map((item) => [item.name, !!item.equipped])).toEqual([['Longsword', false], ['Shield', true], ['Dagger', true], ['Torch', false]]);
  });
  it('says so where the row is another one by now', async () => {
    show(PACK);
    mocks.getCharacter.mockImplementation(async () => ({ character: { id: 'c1', data: { ...stored, inventory: [{ name: 'Torch' }] }, updatedAt: 'v9' } }));
    put('Plate Armor', 'Worn');
    expect(await screen.findByText(/The inventory changed meanwhile/)).toBeInTheDocument();
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
  });
});

describe('by keyboard', () => {
  it('opens the Place select, finds by letter and picks', async () => {
    show(PACK);
    openRow('Longsword');
    placeBox('Longsword')!.focus();
    await userEvent.keyboard('{Enter}m{Enter}');
    await saved();
    expect(row('Longsword')).toMatchObject({ equipped: true, hand: 'main' });
  });
});

describe('a second copy of an attuned item', () => {
  const RINGS: FifthEditionInventoryItem[] = [{ name: 'Ring of Protection', requiresAttunement: true, attuned: true, equipped: true }, { name: 'Ring of Protection', requiresAttunement: true }];
  const attuneSecond = () => attune('Ring of Protection');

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
