// Added for Mistwarden on 2026-12-15.
/** Which kind of change a pick was (equipChange.ts), through the real picks of sheetMechanics. */
import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData, FifthEditionInventoryItem } from '@/types/game-systems/fifthEdition';
import { equipChangeOf, equipFootOf } from '../equipChange';
import { equipRulesOf } from '../rules/equipCosts';
import { pickArmor, pickAttuned, pickHand, pickWorn, takeOffHeld } from '../sheetMechanics';

type Row = FifthEditionInventoryItem;
const score = { score: 10, modifier: 0 };
const sheet = (inventory: Row[]): FifthEditionCharacterData => ({
  characterName: 'Test', class: 'Fighter', level: 3, race: 'Human', proficiencyBonus: 2,
  stats: { strength: score, dexterity: score, constitution: score, intelligence: score, wisdom: score, charisma: score },
  hp: { maximum: 20, current: 20, temporary: 0 }, inventory,
});
const on = (name: string, more: Partial<Row> = {}): Row => ({ name, equipped: true, ...more });
const pack = (name: string, more: Partial<Row> = {}): Row => ({ name, ...more });
const ref = (inventory: Row[], index: number) => ({ index, name: inventory[index].name });
const kind = (inventory: Row[], move: (s: FifthEditionCharacterData) => FifthEditionCharacterData) => equipChangeOf(inventory, move(sheet(inventory)).inventory!);

describe('equipChangeOf', () => {
  it('reads a weapon drawn into a hand as a weapon change', () => {
    const rows = [pack('Longsword')];
    expect(kind(rows, (s) => pickHand(s, 'main', ref(rows, 0)))).toBe('weapon');
  });

  it('is no change when a hand is emptied of a weapon, and one when it is emptied of a shield', () => {
    const rows = [on('Longsword', { hand: 'main' }), on('Shield', { hand: 'off' })];
    expect(kind(rows, (s) => pickHand(s, 'main', null, { from: ref(rows, 0) }))).toBeNull();
    expect(kind(rows, (s) => pickHand(s, 'off', null, { from: ref(rows, 1) }))).toBe('shield');
    expect(kind(rows, (s) => takeOffHeld(s, ref(rows, 0)))).toBeNull();
  });

  it('reads a shield put on as a shield, a worn item as worn, armor as armor', () => {
    const shield = [pack('Shield')];
    expect(kind(shield, (s) => pickHand(s, 'off', ref(shield, 0)))).toBe('shield');
    const worn = [pack('Cloak of Protection', { equippable: true })];
    expect(kind(worn, (s) => pickWorn(s, null, ref(worn, 0)))).toBe('worn');
    const armor = [pack('Chain Mail')];
    expect(kind(armor, (s) => pickArmor(s, null, ref(armor, 0)))).toBe('armor');
  });

  it('counts armor and a worn item taken off as one change each', () => {
    const armor = [on('Chain Mail')];
    expect(kind(armor, (s) => pickArmor(s, ref(armor, 0), null))).toBe('armor');
    const worn = [on('Cloak of Protection', { equippable: true })];
    expect(kind(worn, (s) => pickWorn(s, ref(worn, 0), null))).toBe('worn');
  });

  it('counts armor swapped for another armor as one armor change', () => {
    const rows = [on('Leather Armor'), pack('Chain Mail')];
    expect(kind(rows, (s) => pickArmor(s, ref(rows, 0), ref(rows, 1)))).toBe('armor');
  });

  it('reads a shield swapped for a weapon as one weapon change, the shield off costs nothing', () => {
    const rows = [on('Shield', { hand: 'off' }), pack('Handaxe')];
    expect(kind(rows, (s) => pickHand(s, 'off', ref(rows, 1), { from: ref(rows, 0) }))).toBe('weapon');
  });

  it('reads a two-handed weapon that pushes a shield off as one weapon change', () => {
    const rows = [on('Shield', { hand: 'off' }), pack('Greatsword')];
    const out = kind(rows, (s) => pickHand(s, 'main', ref(rows, 1), { makeRoom: true }));
    expect(out).toBe('weapon');
    const done = pickHand(sheet(rows), 'main', ref(rows, 1), { makeRoom: true }).inventory!;
    expect(done[0].equipped).toBe(false);
  });

  it('reads a shield that pushes a weapon off as a shield change', () => {
    const rows = [on('Greatsword', { hand: 'main' }), pack('Shield')];
    expect(kind(rows, (s) => pickHand(s, 'off', ref(rows, 1), { makeRoom: true }))).toBe('shield');
  });

  it('is no change when the grip of the held weapon changes', () => {
    const rows = [on('Longsword', { hand: 'main', hands: 1 })];
    expect(kind(rows, (s) => pickHand(s, 'main', { ...ref(rows, 0), grip: 2 }))).toBeNull();
  });

  it('reads a re-grip to two hands that takes the shield off as a shield change: nothing is put on, the shield comes off', () => {
    const rows = [on('Longsword', { hand: 'main', hands: 1 }), on('Shield', { hand: 'off' })];
    expect(kind(rows, (s) => pickHand(s, 'main', { ...ref(rows, 0), grip: 2 }, { from: ref(rows, 0), makeRoom: true }))).toBe('shield');
    // Without room made the shield stays and nothing changes.
    expect(kind(rows, (s) => pickHand(s, 'main', { ...ref(rows, 0), grip: 2 }, { from: ref(rows, 0) }))).toBeNull();
  });

  it('is no change when a held weapon moves to the other hand', () => {
    const rows = [on('Longsword', { hand: 'main' })];
    expect(equipChangeOf(rows, [on('Longsword', { hand: 'off' })])).toBeNull();
  });

  it('reads the second dagger of one row, now in each hand, as a weapon change', () => {
    const before = [on('Dagger', { hand: 'main', quantity: 2 })];
    expect(equipChangeOf(before, [on('Dagger', { hand: 'each', quantity: 2 })])).toBe('weapon');
    expect(equipChangeOf([on('Dagger', { hand: 'each', quantity: 2 })], [on('Dagger', { hand: 'each', quantity: 2 })])).toBeNull();
  });

  it('is no change for attuning alone, and one for an item put on with it', () => {
    const sword = [on('Longsword', { hand: 'main', requiresAttunement: true })];
    expect(kind(sword, (s) => pickAttuned(s, null, ref(sword, 0)))).toBeNull();
    const ring = [pack('Ring of Protection', { requiresAttunement: true })];
    expect(kind(ring, (s) => pickAttuned(s, null, ref(ring, 0)))).toBe('worn');
    const attuned = [on('Ring of Protection', { requiresAttunement: true, attuned: true })];
    expect(kind(attuned, (s) => pickAttuned(s, ref(attuned, 0), null))).toBe('worn');
    expect(equipChangeOf([on('Ring of Protection', { attuned: true })], [on('Ring of Protection', { attuned: false })])).toBeNull();
  });

  it('is no change for two equal inventories', () => {
    const rows = [on('Longsword', { hand: 'main' }), on('Shield', { hand: 'off' }), on('Chain Mail')];
    expect(equipChangeOf(rows, rows)).toBeNull();
  });
});

describe('equipFootOf', () => {
  const rules = (over: Record<string, unknown> = {}) => equipRulesOf(over);
  it('says the free change, then the cost, and the cost alone once the free ones are used', () => {
    expect(equipFootOf(rules(), ['weapon'], 0)).toBe('In combat, the first weapon change each turn is free, then an action.');
    expect(equipFootOf(rules(), ['weapon'], 1)).toBe('This change costs an action.');
    expect(equipFootOf(rules({ freeWeaponChanges: 2, equipCostWeapon: 'bonus' }), ['weapon'], 1)).toBe('In combat, the first two weapon changes each turn are free, then a bonus action.');
    expect(equipFootOf(rules({ freeWeaponChanges: 0 }), ['weapon'], 0)).toBe('In combat, a weapon change costs an action.');
  });
  it('names each kind, and nothing where the change is free of cost', () => {
    expect(equipFootOf(rules(), ['shield'], 0)).toBe('In combat, a shield costs an action.');
    expect(equipFootOf(rules({ equipCostWorn: 'bonus' }), ['worn'], 0)).toBe('In combat, a worn item costs a bonus action.');
    expect(equipFootOf(rules(), ['armor'], 0)).toBeUndefined();
    expect(equipFootOf(rules({ armorInCombat: true }), ['armor'], 0)).toBe('In combat, armor costs an action.');
    expect(equipFootOf(rules({ equipCostWeapon: 'none' }), ['weapon'], 0)).toBeUndefined();
    expect(equipFootOf(rules(), [], 0)).toBeUndefined();
  });
  it('gives one line for each kind when the menu has several, the used weapon line naming itself', () => {
    expect(equipFootOf(rules(), ['weapon', 'shield', 'weapon'], 1)).toBe('A weapon change now costs an action. In combat, a shield costs an action.');
  });
});
