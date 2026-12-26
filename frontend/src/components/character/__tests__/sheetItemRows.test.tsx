// Added for Mistwarden on 2026-12-25.
/** Adding, editing and removing inventory rows through useSheetActions: the index fix for stored attacks, and two clients saving at once. */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { Character } from '@/types';
import type { FifthEditionCharacterData, FifthEditionInventoryItem } from '@/types/game-systems/fifthEdition';
import { useSheetActions } from '../useSheetActions';
import { deriveAttacks } from '@/utils/rules/effects';
import { consumeItem, withoutItem } from '@/utils/sheetMechanics';

const mocks = vi.hoisted(() => ({ getCharacter: vi.fn(), updateCharacter: vi.fn() }));
vi.mock('@/services/api', () => ({ api: { getCharacter: mocks.getCharacter, updateCharacter: mocks.updateCharacter } }));

const score = { score: 10, modifier: 0 };
const row = (name: string, over: Partial<FifthEditionInventoryItem> = {}): FifthEditionInventoryItem => ({ name, quantity: 1, ...over });
const sheet = (over: Partial<FifthEditionCharacterData> = {}): FifthEditionCharacterData => ({
  characterName: 'Test', class: 'Fighter', level: 3, race: 'Human', proficiencyBonus: 2,
  stats: { strength: score, dexterity: score, constitution: score, intelligence: score, wisdom: score, charisma: score },
  hp: { maximum: 20, current: 20, temporary: 0 },
  inventory: [row('Rope, hempen'), row('Torch'), row('Lantern')],
  ...over,
});

/** Stores what it is sent and answers 409 to a version that is not the stored one; `bump` is another client's save. */
function setup(data = sheet(), isGm = false) {
  let stored = { id: 'c1', userId: 'u', campaignId: 'camp', data } as unknown as Character;
  let version = 1;
  mocks.getCharacter.mockImplementation(async () => ({ character: { ...stored, updatedAt: `v${version}` } }));
  mocks.updateCharacter.mockImplementation(async (_id: string, body: { data: FifthEditionCharacterData; updatedAt: string }) => {
    if (body.updatedAt !== `v${version}`) throw Object.assign(new Error('stale'), { response: { status: 409 } });
    version += 1;
    stored = { ...stored, data: body.data as never };
    return { character: { ...stored, updatedAt: `v${version}` } };
  });
  const opened = { ...stored, updatedAt: 'v1' };
  const hook = renderHook(() => useSheetActions({ character: opened, setCharacter: vi.fn(), canEdit: true, isGm, campaign: { id: 'camp' } as never }));
  return {
    hook,
    live: () => hook.result.current.sheetProps.live!,
    stored: () => stored.data as unknown as FifthEditionCharacterData,
    /** Another client's save, landing between this one's read and its write. */
    meanwhile: (change: (data: FifthEditionCharacterData) => FifthEditionCharacterData) => {
      const once = mocks.getCharacter.getMockImplementation()!;
      mocks.getCharacter.mockImplementationOnce(async (id: string) => {
        const answer = await once(id);
        stored = { ...stored, data: change(stored.data as unknown as FifthEditionCharacterData) as never };
        version += 1;
        return answer;
      });
    },
  };
}

beforeEach(() => { mocks.getCharacter.mockReset(); mocks.updateCharacter.mockReset(); });

describe('a row taken out and the attacks that name rows by place', () => {
  // Rope (0), a club (1) with an attack made by hand from it, a dagger (2): without the rewrite the dagger moves onto 1
  // and the club's stored attack stands for it, so the dagger's own attack is gone.
  const armed = () => sheet({
    inventory: [row('Rope, hempen'), row('Club', { equipped: true }), row('Dagger', { equipped: true })],
    attacks: [{ name: 'Big Stick', attackBonus: 4, damageRoll: '1d4+2', damageType: 'bludgeoning', derivedFrom: { inventoryIndex: 1 } }],
  });
  const names = (data: FifthEditionCharacterData) => deriveAttacks(data, []).map((a) => a.name);

  it('keeps the dagger\'s attack when the rope goes', () => {
    expect(names(armed())).toContain('Dagger');
    const after = withoutItem(armed(), 0);
    expect(after.attacks![0].derivedFrom).toEqual({ inventoryIndex: 0 });
    expect(names(after)).toContain('Dagger');
    expect(names(after)).not.toContain('Club');
  });

  it('keeps the attack of a removed row as one typed by hand, also when the last of an item is used up', () => {
    const after = consumeItem(armed(), 1);
    expect(after.attacks).toEqual([{ name: 'Big Stick', attackBonus: 4, damageRoll: '1d4+2', damageType: 'bludgeoning' }]);
    expect(names(after)).toContain('Dagger');
  });
});

describe('two clients at once', () => {
  it('keeps both changes of one row when they touch different fields, and the later one of the same field', async () => {
    const s = setup();
    const torch = sheet().inventory![1];
    s.meanwhile((data) => ({ ...data, inventory: data.inventory!.map((r, i) => (i === 1 ? { ...r, quantity: 5, notes: 'the DM' } : r)) }));
    let taken = false;
    await act(async () => { taken = await s.live().changeItem!(1, torch, { ...torch, weight: 1, notes: 'the player' }); });
    expect(taken).toBe(true);
    expect(mocks.updateCharacter).toHaveBeenCalledTimes(2);
    expect(s.stored().inventory![1]).toEqual({ name: 'Torch', quantity: 5, weight: 1, notes: 'the player' });
  });

  it('takes a field off where the window did', async () => {
    const worn = row('Cloak', { armor: { kind: 'light', base: 11 } });
    const s = setup(sheet({ inventory: [worn] }));
    const { armor: _, ...plain } = worn;
    await act(async () => { await s.live().changeItem!(0, worn, plain); });
    expect(s.stored().inventory![0]).toEqual({ name: 'Cloak', quantity: 1 });
  });

  it('refuses to remove or edit a row that moved meanwhile, and saves nothing of it', async () => {
    const s = setup();
    s.meanwhile((data) => ({ ...data, inventory: data.inventory!.slice(1) }));
    let taken = true;
    await act(async () => { taken = await s.live().removeItem!(1, 'Torch'); });
    expect(taken).toBe(false);
    expect(s.hook.result.current.sheetProblem).toMatch(/inventory changed meanwhile/);
    expect(s.stored().inventory!.map((r) => r.name)).toEqual(['Torch', 'Lantern']);
  });

  it('removes the row where it still is, and adds to what is stored now', async () => {
    const s = setup();
    s.meanwhile((data) => ({ ...data, inventory: [...data.inventory!, row('Chalk')] }));
    await act(async () => { await s.live().removeItem!(1, 'Torch'); });
    await act(async () => { await s.live().addItems!((stored) => [...stored, row('Bell')]); });
    expect(s.stored().inventory!.map((r) => r.name)).toEqual(['Rope, hempen', 'Lantern', 'Chalk', 'Bell']);
  });
});

describe('two rows with one name', () => {
  const first = row('Dagger', { notes: 'the old one' });
  const second = row('Dagger', { notes: 'the silvered one', weight: 1 });
  const without = (at: number) => (data: FifthEditionCharacterData) => ({ ...data, inventory: data.inventory!.filter((_, i) => i !== at) });
  const seen = { row: first, twice: true };
  type Live = ReturnType<ReturnType<typeof setup>['live']>;
  /** Every change by place and name, each made of the first of the two. */
  const changes: Array<[string, (live: Live) => unknown]> = [
    ['edit', (live) => live.changeItem!(0, first, { ...first, weight: 9 }, seen)],
    ['remove', (live) => live.removeItem!(0, 'Dagger')],
    ['quantity', (live) => live.setItemQuantity!(0, 'Dagger', 4)],
    ['use up', (live) => live.useUpItem!(0, 'Dagger')],
    ['ammunition', (live) => live.items!.fire(0, 'Dagger')],
    ['equip', (live) => live.pickEquipment('main', null, { index: 0, name: 'Dagger' })],
  ];
  const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

  it.each(changes)('%s: refuses where the first was removed while the save was under way, and writes nothing', async (_name, change) => {
    const s = setup(sheet({ inventory: [first, second] }));
    s.meanwhile(without(0));
    await act(async () => { await change(s.live()); });
    await settle();
    expect(s.hook.result.current.sheetProblem).toBe('The inventory changed meanwhile. Open the sheet again.');
    expect(s.stored().inventory).toEqual([second]);
  });

  it.each(changes)('%s: goes through where nothing changed', async (_name, change) => {
    const s = setup(sheet({ inventory: [first, second] }));
    await act(async () => { await change(s.live()); });
    await settle();
    expect(s.hook.result.current.sheetProblem).toBeFalsy();
    expect(s.stored().inventory).not.toEqual([first, second]);
    // The other hand may be named on it; the second dagger is otherwise as it was.
    expect(s.stored().inventory!.slice(-1)[0]).toMatchObject(second);
  });

  it('charges: refuses as well, by hand and by use', async () => {
    const wands = [row('Wand', { charges: { max: 7, used: 1, recharge: 'dawn' } }), row('Wand', { charges: { max: 3, used: 0, recharge: 'dawn' } })];
    for (const change of [(live: Live) => live.setCharges(0, 'Wand', 2), (live: Live) => live.useItem(0, 'Wand')]) {
      const s = setup(sheet({ inventory: wands }));
      s.meanwhile(without(0));
      await act(async () => { change(s.live()); });
      await settle();
      expect(s.hook.result.current.sheetProblem).toMatch(/changed meanwhile/);
      expect(s.stored().inventory).toEqual([wands[1]]);
    }
  });

  it('refuses a window opened on the first where the sheet shows the second alone by now', async () => {
    for (const change of [
      (live: Live) => live.changeItem!(0, first, { ...first, weight: 9 }, seen),
      (live: Live) => live.removeItem!(0, 'Dagger', seen),
      (live: Live) => live.setItemQuantity!(0, 'Dagger', 4, seen),
      (live: Live) => live.pickEquipment('main', null, { index: 0, name: 'Dagger', seen }),
    ]) {
      const s = setup(sheet({ inventory: [second] }));
      await act(async () => { await change(s.live()); });
      expect(s.hook.result.current.sheetProblem).toMatch(/changed meanwhile/);
      expect(mocks.updateCharacter).not.toHaveBeenCalled();
    }
  });

  it('passes two equal rows, whichever of them went', async () => {
    const s = setup(sheet({ inventory: [first, { ...first }] }));
    s.meanwhile(without(0));
    await act(async () => { await s.live().removeItem!(0, 'Dagger'); });
    expect(s.stored().inventory).toEqual([]);
  });

  it('passes one row alone whose quantity changed meanwhile, and compares by field, not by the order of the keys', async () => {
    const alone = setup(sheet({ inventory: [first] }));
    alone.meanwhile((data) => ({ ...data, inventory: [{ ...first, quantity: 7 }] }));
    await act(async () => { await alone.live().removeItem!(0, 'Dagger'); });
    expect(alone.stored().inventory).toEqual([]);

    const turned = setup(sheet({ inventory: [first, second] }));
    turned.meanwhile((data) => ({ ...data, inventory: [Object.fromEntries(Object.entries(first).reverse()) as never, second] }));
    await act(async () => { await turned.live().removeItem!(0, 'Dagger'); });
    expect(turned.stored().inventory).toEqual([second]);
  });

  it('refuses where a second of the name came in meanwhile and the row is another', async () => {
    const s = setup(sheet({ inventory: [first] }));
    s.meanwhile((data) => ({ ...data, inventory: [second, first] }));
    await act(async () => { await s.live().removeItem!(0, 'Dagger'); });
    expect(s.stored().inventory).toEqual([second, first]);
  });
});

describe('a cursed item that holds', () => {
  const bound = () => sheet({ inventory: [row('Ring', { requiresAttunement: true, attuned: true, curse: { bindsAttunement: true, bindsWearing: false } } as never)] });

  it('is not removed by the player, and is by the DM', async () => {
    const player = setup(bound());
    await act(async () => { await player.live().removeItem!(0, 'Ring'); });
    expect(player.stored().inventory).toHaveLength(1);
    expect(mocks.updateCharacter).not.toHaveBeenCalled();
    expect(player.hook.result.current.sheetProblem).toMatch(/curse/i);
    const gm = setup(bound(), true);
    await act(async () => { await gm.live().removeItem!(0, 'Ring'); });
    expect(gm.stored().inventory).toEqual([]);
  });
});
