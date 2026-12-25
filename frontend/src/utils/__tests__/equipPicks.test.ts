// Added for Mistwarden on 2026-12-15.
/** Picks in the sheet's equipment places (sheetMechanics.ts): each is set, not flipped, so one applied again after a 409 changes nothing more. */
import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData, FifthEditionInventoryItem } from '@/types/game-systems/fifthEdition';
import type { ItemSummary } from '@/types/items';
import {
  consumeItem, equipPlaces, equipSlotWarnings, handConflict, pickArmor, pickAttuned, pickHand, pickWorn, placeOptions, takeOffHeld, takeOffQuestion, takenOffLine,
  toggleAttune, toggleEquip, type HandPick,
} from '../sheetMechanics';

type Row = FifthEditionInventoryItem;
type Sheet = FifthEditionCharacterData;
const score = { score: 10, modifier: 0 };
const sheet = (inventory: Row[]): Sheet => ({
  characterName: 'Test', class: 'Fighter', level: 3, race: 'Human', proficiencyBonus: 2,
  stats: { strength: score, dexterity: score, constitution: score, intelligence: score, wisdom: score, charisma: score },
  hp: { maximum: 20, current: 20, temporary: 0 }, inventory,
});
const on = (name: string, more: Partial<Row> = {}): Row => ({ name, equipped: true, ...more });
const pack = (name: string, more: Partial<Row> = {}): Row => ({ name, ...more });
/** The inventory after the move, made twice: the second time must change nothing. */
const after = (inventory: Row[], move: (s: Sheet) => Sheet): Row[] => {
  const once = move(sheet(inventory));
  expect(move(once)).toEqual(once);
  return once.inventory!;
};
const ref = (inventory: Row[], index: number) => ({ index, name: inventory[index].name });
const hands = (inventory: Row[]) => {
  const { main, off, moreHeld } = equipPlaces(inventory);
  const name = (i: number | null) => (i === null ? null : inventory[i].name);
  return [name(main), name(off), ...moreHeld.map(name)];
};

describe('the armor place', () => {
  const rows = [on('Leather'), pack('Chain Mail')];
  it('puts the new armor on and the one that was there off', () => {
    expect(after(rows, (s) => pickArmor(s, ref(rows, 0), ref(rows, 1)))).toEqual([{ name: 'Leather', equipped: false }, on('Chain Mail')]);
  });
  it('is emptied by nothing, and the same armor picked again stays on', () => {
    expect(after(rows, (s) => pickArmor(s, ref(rows, 0), null))[0].equipped).toBe(false);
    expect(after(rows, (s) => pickArmor(s, ref(rows, 0), ref(rows, 0)))).toEqual(rows);
  });
  it('two armors worn: the other one stays by hand, and comes off when room is made', () => {
    const two = [on('Leather'), on('Hide'), pack('Chain Mail')];
    expect(equipPlaces(after(two, (s) => pickArmor(s, ref(two, 0), ref(two, 2)))).armor).toEqual([1, 2]);
    expect(equipPlaces(after(two, (s) => pickArmor(s, ref(two, 0), ref(two, 2), { makeRoom: true }))).armor).toEqual([2]);
  });
});

describe('the hands', () => {
  it('the new item in, the former one off and in no hand', () => {
    const rows = [on('Club', { hand: 'main' }), on('Shield', { hand: 'off' }), pack('Mace')];
    expect(after(rows, (s) => pickHand(s, 'main', ref(rows, 2)))).toEqual([{ name: 'Club', equipped: false }, on('Shield', { hand: 'off' }), on('Mace', { hand: 'main' })]);
  });
  it('emptying one hand leaves the other where it was, also on rows from before `hand`', () => {
    const rows = [on('Shortsword'), on('Dagger')];
    expect(hands(after(rows, (s) => pickHand(s, 'main', null)))).toEqual([null, 'Dagger']);
    expect(hands(after(rows, (s) => pickHand(s, 'off', null)))).toEqual(['Shortsword', null]);
  });
  it('emptied twice, an item held past the hands that took the free one stays, given what was there', () => {
    const rows = [on('Club'), on('Dagger'), on('Handaxe')];
    expect(hands(after(rows, (s) => pickHand(s, 'main', null, { from: ref(rows, 0) })))).toEqual(['Handaxe', 'Dagger']);
  });
  it('the same single item moves from hand to hand', () => {
    const rows = [on('Dagger', { hand: 'main' })];
    expect(hands(after(rows, (s) => pickHand(s, 'off', ref(rows, 0))))).toEqual([null, 'Dagger']);
    const two = [on('Club'), on('Dagger')];
    expect(hands(after(two, (s) => pickHand(s, 'main', ref(two, 1))))).toEqual(['Dagger', null]);
  });
  describe('two of one row', () => {
    const rows = [on('Dagger', { quantity: 2, hand: 'main' }), pack('Mace')];
    const each = [on('Dagger', { quantity: 2, hand: 'each' }), pack('Mace'), pack('Greatsword')];
    it('are one in each hand, picked into either', () => {
      expect(after(rows, (s) => pickHand(s, 'off', ref(rows, 0)))[0].hand).toBe('each');
      const off = [on('Dagger', { quantity: 2, hand: 'off' })];
      expect(after(off, (s) => pickHand(s, 'main', ref(off, 0)))[0].hand).toBe('each');
      expect(after(each, (s) => pickHand(s, 'main', ref(each, 0)))).toEqual(each);
    });
    it('one taken away or replaced leaves the other in its hand', () => {
      expect(after(each, (s) => pickHand(s, 'off', null))[0]).toEqual(on('Dagger', { quantity: 2, hand: 'main' }));
      expect(after(each, (s) => pickHand(s, 'main', null))[0]).toEqual(on('Dagger', { quantity: 2, hand: 'off' }));
      expect(hands(after(each, (s) => pickHand(s, 'main', ref(each, 1))))).toEqual(['Mace', 'Dagger']);
    });
    it('a greatsword in the main hand leaves one in the other, which is too much', () => {
      expect(hands(after(each, (s) => pickHand(s, 'main', ref(each, 2))))).toEqual(['Greatsword', 'Dagger']);
      expect(handConflict(each, 'main', ref(each, 2))?.takeOff).toEqual([{ index: 0, name: 'Dagger' }]);
      expect(hands(after(each, (s) => pickHand(s, 'main', ref(each, 2), { makeRoom: true })))).toEqual(['Greatsword', null]);
    });
  });
  describe('a greatsword over a shield', () => {
    const rows = [on('Shield'), pack('Greatsword')];
    it('by hand: both stay, warned', () => {
      const held = after(rows, (s) => pickHand(s, 'main', ref(rows, 1)));
      expect(hands(held)).toEqual(['Greatsword', 'Shield']);
      expect([...equipSlotWarnings(held).values()]).toEqual(['Three hands in use', 'Three hands in use']);
    });
    it('with room made: the shield comes off', () => {
      expect(handConflict(rows, 'main', ref(rows, 1))).toEqual({ reason: 'Greatsword needs both hands', takeOff: [{ index: 0, name: 'Shield' }] });
      const held = after(rows, (s) => pickHand(s, 'main', ref(rows, 1), { makeRoom: true }));
      expect(held).toEqual([{ name: 'Shield', equipped: false }, on('Greatsword', { hand: 'main' })]);
    });
    it('the other way round the greatsword comes off', () => {
      const two = [on('Greatsword'), pack('Shield')];
      expect(takeOffQuestion(handConflict(two, 'off', ref(two, 1))!)).toBe('Shield needs a free hand. Take off the Greatsword?');
      expect(hands(after(two, (s) => pickHand(s, 'off', ref(two, 1), { makeRoom: true })))).toEqual([null, 'Shield']);
      expect(hands(after(two, (s) => pickHand(s, 'off', ref(two, 1))))).toEqual(['Greatsword', 'Shield']);
    });
    it('the place\'s own former item is no conflict', () => {
      const own = [on('Greatsword'), pack('Dagger'), pack('Maul')];
      expect(handConflict(own, 'main', ref(own, 1))).toBeNull();
      expect(handConflict(own, 'main', ref(own, 2))).toBeNull();
      expect(handConflict(own, 'main', null)).toBeNull();
    });
  });
  it('a versatile weapon: one hand, then both, then a shield beside it', () => {
    const rows = [pack('Longsword'), pack('Shield')];
    const one = after(rows, (s) => pickHand(s, 'main', { ...ref(rows, 0), grip: 1 }));
    expect(one[0]).toEqual(on('Longsword', { hands: 1, hand: 'main' }));
    const both = after(one, (s) => pickHand(s, 'main', { ...ref(rows, 0), grip: 2 }));
    expect(both[0]).toEqual(on('Longsword', { hands: 2, hand: 'main' }));
    // The shield takes nothing off, only one hand from the grip; by hand the grip stays and is warned.
    const conflict = handConflict(both, 'off', ref(rows, 1))!;
    expect(conflict).toEqual({ reason: 'Shield needs a free hand', takeOff: [], oneHand: { index: 0, name: 'Longsword' } });
    expect(takeOffQuestion(conflict)).toBe('Shield needs a free hand. Hold the Longsword in one hand?');
    expect(takenOffLine(conflict)).toBe('Longsword held in one hand: Shield needs a free hand');
    expect(after(both, (s) => pickHand(s, 'off', ref(rows, 1), { makeRoom: true }))).toEqual([on('Longsword', { hands: 1, hand: 'main' }), on('Shield', { hand: 'off' })]);
    const byHand = after(both, (s) => pickHand(s, 'off', ref(rows, 1)));
    expect(byHand[0].hands).toBe(2);
    expect(equipSlotWarnings(byHand).size).toBe(2);
  });
  it('a versatile weapon gripped in both hands goes to the off hand in one; a two-handed one is main', () => {
    const rows = [on('Longsword', { hands: 2, hand: 'main' }), pack('Greatsword')];
    expect(after(rows, (s) => pickHand(s, 'off', ref(rows, 0)))[0]).toEqual(on('Longsword', { hands: 1, hand: 'off' }));
    expect(hands(after(rows, (s) => pickHand(s, 'off', ref(rows, 1))))).toEqual(['Greatsword', null]);
  });
  it('three held, old data: room made takes off what is past the hands, and says both', () => {
    const rows = [on('Longsword', { hands: 2 }), on('Club'), on('Handaxe'), pack('Shield')];
    const conflict = handConflict(rows, 'off', ref(rows, 3))!;
    expect(takenOffLine(conflict)).toBe('Handaxe taken off and Longsword held in one hand: Shield needs a free hand');
    expect(takeOffQuestion(conflict)).toBe('Shield needs a free hand. Take off the Handaxe and hold the Longsword in one hand?');
    expect(hands(after(rows, (s) => pickHand(s, 'off', ref(rows, 3), { makeRoom: true })))).toEqual(['Longsword', 'Shield']);
  });
  it('a held item past the hands is taken off, and stays off', () => {
    const rows = [on('Club'), on('Dagger'), on('Handaxe', { hand: 'main' })];
    expect(after(rows, (s) => takeOffHeld(s, ref(rows, 2)))[2]).toEqual({ name: 'Handaxe', equipped: false });
  });
  it('checks the row by index and name, and takes nothing that is not held', () => {
    const rows = [pack('Dagger'), pack('Arrows')];
    expect(() => pickHand(sheet(rows), 'main', { index: 0, name: 'Club' })).toThrow('The inventory changed meanwhile');
    expect(() => pickHand(sheet(rows), 'main', ref(rows, 1))).toThrow('Arrows is not held in a hand.');
  });
  it('the old switch takes the hand away with the item', () => {
    expect(toggleEquip(sheet([on('Dagger', { hand: 'off' })]), 0).inventory).toEqual([{ name: 'Dagger', equipped: false }]);
  });
  it('whatever the menus offer lands in its hand, twice is as once, and room made leaves no more than two hands', () => {
    let seed = 20261215;
    const next = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    const of = <T,>(list: readonly T[]): T => list[Math.floor(next() * list.length)];
    for (let round = 0; round < 3000; round++) {
      const rows: Row[] = Array.from({ length: 1 + Math.floor(next() * 6) }, () => ({
        name: of(['Dagger', 'Club', 'Longsword', 'Greatsword', 'Maul', 'Shield', 'Quarterstaff']), equipped: next() < 0.6, quantity: of([undefined, 1, 2]),
        hands: of([undefined, undefined, 1, 2] as const), hand: of([undefined, 'main', 'off', 'each'] as const),
      }));
      const hand = of(['main', 'off'] as const);
      const options = placeOptions(rows, hand);
      const was = equipPlaces(rows)[hand];
      const makeRoom = next() < 0.5;
      if (next() < 0.2 || !options.length) {
        if (was !== null) after(rows, (s) => pickHand(s, hand, null, { from: ref(rows, was) }));
        continue;
      }
      const pick: HandPick = of(options);
      const held = after(rows, (s) => pickHand(s, hand, pick, { makeRoom }));
      const said = JSON.stringify({ rows, hand, pick, held });
      const twoHanded = hand === 'off' && equipPlaces(held).main === pick.index;
      expect(equipPlaces(held)[hand] === pick.index || twoHanded, said).toBe(true);
      if (makeRoom) expect(equipSlotWarnings(held).size, said).toBe(0);
    }
  });
});

describe('the attuned places', () => {
  const rows = [on('Ring of Protection', { requiresAttunement: true, attuned: true }), pack('Cloak of Protection', { requiresAttunement: true }), pack('Flame Tongue (longsword)', { requiresAttunement: true })];
  it('attuned and worn, and what was there neither', () => {
    const [ring, cloak] = after(rows, (s) => pickAttuned(s, ref(rows, 0), ref(rows, 1)));
    expect(ring).toMatchObject({ attuned: false, equipped: false });
    expect(cloak).toMatchObject({ attuned: true, equipped: true });
  });
  it('a held item is attuned without being equipped, and stays held when its place is emptied', () => {
    expect(after(rows, (s) => pickAttuned(s, null, ref(rows, 2)))[2]).toEqual(pack('Flame Tongue (longsword)', { requiresAttunement: true, attuned: true }));
    const held = [on('Flame Tongue (longsword)', { requiresAttunement: true, attuned: true, hand: 'main' }), on('Elven Chain', { attuned: true })];
    expect(after(held, (s) => pickAttuned(s, ref(held, 0), null))[0]).toMatchObject({ attuned: false, equipped: true, hand: 'main' });
    expect(after(held, (s) => pickAttuned(s, ref(held, 1), null))[1]).toEqual(on('Elven Chain', { attuned: false }));
  });
  it('refuses an item that needs no attunement, as the switch does', () => {
    const plain = [pack('Backpack')];
    expect(() => pickAttuned(sheet(plain), null, ref(plain, 0))).toThrow('Backpack needs no attunement.');
  });
  it('refuses a second copy of an attuned item with a reason, unless the DM overrules', () => {
    const two = [on('Ring of Protection', { requiresAttunement: true, attuned: true }), pack('Ring of Protection', { requiresAttunement: true })];
    const reason = "Already attuned to Ring of Protection: a creature can't attune to more than one copy of an item.";
    expect(() => pickAttuned(sheet(two), null, ref(two, 1))).toThrow(reason);
    expect(() => toggleAttune(sheet(two), 1)).toThrow(reason);
    expect(after(two, (s) => pickAttuned(s, null, ref(two, 1), { overrule: true })).map((r) => r.attuned)).toEqual([true, true]);
    expect(toggleAttune(sheet(two), 1, { overrule: true }).inventory!.map((r) => r.attuned)).toEqual([true, true]);
    // One for the other is no second copy.
    expect(after(two, (s) => pickAttuned(s, ref(two, 0), ref(two, 1))).map((r) => r.attuned)).toEqual([false, true]);
  });
  it('refuses whatever breaks free of a curse the row shows, as the server does, unless the DM overrules', () => {
    const curse = { text: 'Kept close', bindsAttunement: true, bindsWearing: true };
    const rows = [on('Demon Armor', { attuned: true, requiresAttunement: true, curse, kind: 'armor', armor: { kind: 'heavy', base: 18 } }), pack('Leather', { kind: 'armor', armor: { kind: 'light', base: 11 } })];
    const held = ref(rows, 0);
    for (const move of [
      (o?: object) => toggleAttune(sheet(rows), 0, o), (o?: object) => toggleEquip(sheet(rows), 0, o), (o?: object) => consumeItem(sheet(rows), 0, o),
      (o?: object) => pickAttuned(sheet(rows), held, null, o), (o?: object) => pickArmor(sheet(rows), held, null, o), (o?: object) => pickArmor(sheet(rows), null, ref(rows, 1), { makeRoom: true, ...o }),
    ]) {
      expect(() => move()).toThrow('Demon Armor is cursed');
      expect(() => move({ overrule: true })).not.toThrow();
    }
    const freed = [{ ...rows[0], curse: { ...curse, lifted: true as const } }];
    expect(toggleEquip(sheet(freed), 0).inventory![0].equipped).toBe(false);
  });
  it('lets a sheet that holds two attuned copies change, one of them ended', () => {
    const two = [on('Ring of Protection', { attuned: true }), on('Ring of Protection', { attuned: true }), pack('Cloak of Protection', { requiresAttunement: true })];
    expect(after(two, (s) => pickAttuned(s, null, ref(two, 2)))[2].attuned).toBe(true);
    expect(toggleAttune(sheet(two), 0).inventory![0].attuned).toBe(false);
  });
});

describe('the worn places', () => {
  it('equips and takes off, and nothing else', () => {
    const rows = [on('Arrows'), pack('Boots of Elvenkind', { requiresAttunement: true })];
    expect(after(rows, (s) => pickWorn(s, ref(rows, 0), ref(rows, 1)))).toEqual([{ name: 'Arrows', equipped: false }, on('Boots of Elvenkind', { requiresAttunement: true })]);
    expect(after(rows, (s) => pickWorn(s, ref(rows, 0), null))[0].equipped).toBe(false);
  });
  it('an attuned ring that is not worn is put on here, and then reads as attuned', () => {
    const rows = [pack('Ring of Protection', { attuned: true })];
    expect(equipPlaces(after(rows, (s) => pickWorn(s, null, ref(rows, 0))))).toMatchObject({ attuned: [0], worn: [] });
  });
});

describe('placeOptions', () => {
  const rows: Row[] = [
    on('Longsword', { hand: 'main' }), pack('Greatsword'), pack('Dagger', { quantity: 2 }), on('Shield', { hand: 'off' }), on('Leather'), pack('Chain Mail'),
    on('Ring of Protection', { requiresAttunement: true, attuned: true }), pack('Cloak of Protection', { requiresAttunement: true }), on('Arrows'), pack('Torch'),
    pack('Amulet of Health', { requiresAttunement: true, attuned: true }),
  ];
  const names = (...args: Parameters<typeof placeOptions>) => placeOptions(...args).map((o) => `${o.name}${o.grip ? ` ${o.grip}` : ''}`);
  it('the main hand: weapons, a versatile one in either grip', () => {
    expect(names(rows, 'main')).toEqual(['Longsword 1', 'Longsword 2', 'Greatsword', 'Dagger']);
    expect(placeOptions(rows, 'main')[1]).toEqual({ index: 0, name: 'Longsword', grip: 2 });
  });
  it('a one-handed weapon that is not versatile but held in two: both grips, so it can go back to one', () => {
    const sword: Row = { name: 'Old sword', kind: 'weapon', properties: ['finesse'], equipped: true, hands: 2 };
    expect(placeOptions([sword], 'main')).toEqual([{ index: 0, name: 'Old sword', grip: 1 }, { index: 0, name: 'Old sword', grip: 2 }]);
    expect(placeOptions([{ ...sword, hands: 1 }], 'main')).toEqual([{ index: 0, name: 'Old sword' }]);
    expect(placeOptions([{ ...sword, equipped: false }], 'off')).toEqual([]);
  });
  it('the off hand: one-handed weapons and shields, the main hand\'s own only where there are two', () => {
    expect(names(rows, 'off')).toEqual(['Dagger', 'Shield']);
    expect(names([on('Dagger', { quantity: 2 })], 'off')).toEqual(['Dagger']);
    expect(names([on('Dagger', { quantity: 1 })], 'off')).toEqual([]);
    expect(names([pack('Longsword', { hands: 2 })], 'off')).toEqual(['Longsword']);
  });
  it('a place of several like ones: its own item, and none that is in another', () => {
    expect(names(rows, 'armor', { own: 4 })).toEqual(['Leather', 'Chain Mail']);
    expect(names(rows, 'armor')).toEqual(['Chain Mail']);
    expect(names(rows, 'attuned', { own: 6 })).toEqual(['Ring of Protection', 'Cloak of Protection']);
    expect(names(rows, 'attuned')).toEqual(['Cloak of Protection']);
    expect(names(rows, 'worn', { own: 8 })).toEqual(['Cloak of Protection', 'Arrows', 'Amulet of Health']);
    expect(names(rows, 'worn')).toEqual(['Cloak of Protection', 'Amulet of Health']);
    expect(names(rows, 'moreHeld', { own: 0 })).toEqual(['Longsword']);
  });
  it('asks the linked library item, and an attack of its name, whether a row can be worn', () => {
    const boots = [pack('Boots of Elvenkind'), pack('Claw'), pack('Dagger', { equippable: false })];
    expect(names(boots, 'worn')).toEqual([]);
    expect(names(boots, 'worn', { linked: [{ kind: 'wondrous' } as ItemSummary], attacks: [{ name: 'claw ' }] })).toEqual(['Boots of Elvenkind', 'Claw']);
    expect(names(boots, 'main')).toEqual([]);
  });
});
