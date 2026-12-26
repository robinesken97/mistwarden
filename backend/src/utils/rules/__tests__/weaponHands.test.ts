// Added for Mistwarden on 2026-12-14.
/** Every weapon takes hands, read from the row's own data; worn armor's drawbacks (SRD 5.1, "Armor") are applied. */
import { armorDrawbacks, equipConflicts, equipSlotUse, fifthEditionSpeedBreakdown, itemRowData, unproficientArmor } from '../fifthEdition';
import { deriveAttacks, sheetModifiers, sheetRollReasons, sheetTags } from '../effects';
import { backfillInventoryRow, backfillSheetInventory } from '../../../services/inventoryLibraryBackfill';

const worn = <T extends object>(row: T) => ({ ...row, equipped: true });
// A library magic weapon whose name holds no SRD weapon, as itemGive.ts copies it.
const sharpness = { name: 'Sword of Sharpness', kind: 'weapon', subtype: 'Weapon (any sword that deals slashing damage)', rarity: 'very rare' };

describe('every weapon takes hands', () => {
  it('an unknown magic sword takes one hand, the Two-handed switch makes it two', () => {
    expect(equipSlotUse(sharpness)).toEqual({ body: false, hands: 1 });
    expect(equipSlotUse({ ...sharpness, hands: 2 })).toEqual({ body: false, hands: 2 });
  });
  it('reads two-handed from the properties, and the switch wins over them', () => {
    const greataxe = { name: 'Berserker Axe', kind: 'weapon', properties: ['Heavy', 'Two-handed'] };
    expect(equipSlotUse(greataxe).hands).toBe(2);
    expect(equipSlotUse({ ...greataxe, hands: 1 }).hands).toBe(1);
  });
  it('a shield beside a two-handed unknown weapon conflicts', () => {
    expect(equipConflicts([worn({ name: 'Shield' }), { ...sharpness, hands: 2 }], 1)).toEqual({ reason: 'Sword of Sharpness needs both hands', takeOff: [{ index: 0, name: 'Shield' }] });
    expect(equipConflicts([worn({ name: 'Shield' }), sharpness], 1)).toBeNull();
  });
  it('a row with a kind is never read by name: a library Fishing Net is gear, magic armor without AC data still takes the body', () => {
    expect(equipSlotUse({ name: 'Fishing Net', kind: 'gear' })).toEqual({ body: false, hands: 0 });
    expect(equipSlotUse({ name: 'Fishing Spear' })).toEqual({ body: false, hands: 1 }); // typed by hand: the name is read
    expect(equipSlotUse({ name: 'Armor of Invulnerability', kind: 'armor', subtype: 'Armor (plate)' })).toEqual({ body: true, hands: 0 });
  });
  it('ammunition stays slot-free, by its subtype as by its name', () => {
    expect(equipSlotUse({ name: 'Arrow of Slaying', kind: 'weapon', subtype: 'Weapon (arrow)' }).hands).toBe(0);
    expect(equipSlotUse({ name: 'Crossbow Bolts' }).hands).toBe(0);
  });
  it('a hand-typed homebrew weapon is known by weapon damage in its notes', () => {
    expect(equipSlotUse({ name: 'Thornspike', notes: '1d8 slashing; Finesse' }).hands).toBe(1);
    expect(equipSlotUse({ name: 'Necklace of Fireballs', notes: '8d6 fire' }).hands).toBe(0);
  });
});

describe('a versatile weapon in both hands', () => {
  const longsword = { name: 'Longsword', kind: 'weapon', subtype: 'Martial melee weapon', damage: '1d8 slashing', properties: ['Versatile (1d10)'] };
  const sheet = (row: object) => ({ stats: { strength: { score: 16, modifier: 3 }, dexterity: { score: 10, modifier: 0 } }, level: 1, inventory: [worn(row)] });
  it('rolls its versatile dice, and the one-handed row keeps them as a further damage line', () => {
    const [one] = deriveAttacks(sheet(longsword), []);
    expect(one.damageRoll).toBe('1d8+3');
    expect(one.additionalDamage).toEqual([{ label: 'Two-handed', damageRoll: '1d10+3', damageType: 'slashing' }]);
    const [both] = deriveAttacks(sheet({ ...longsword, hands: 2 }), []);
    expect(both.damageRoll).toBe('1d10+3');
    expect(both.additionalDamage).toBeUndefined();
  });
  it('is no Dueling weapon in both hands', () => {
    expect(sheetTags(sheet(longsword)).oneMeleeWeaponOnly).toBe(true);
    expect(sheetTags(sheet({ ...longsword, hands: 2 })).oneMeleeWeaponOnly).toBe(false);
  });
  it('takes one hand by default and two with the switch', () => {
    expect(equipSlotUse(longsword).hands).toBe(1);
    expect(equipSlotUse({ ...longsword, hands: 2 }).hands).toBe(2);
  });
});

describe('worn armor without proficiency', () => {
  const wizard = (armor: string, extra: object = {}) => ({ proficiencies: { armor, weapons: 'Daggers' }, inventory: [worn({ name: 'Leather' })], ...extra });
  it('gives disadvantage on Dexterity saves and Strength checks, and blocks casting', () => {
    const data = wizard('');
    expect(sheetRollReasons(data, { kind: 'save', ability: 'dex' }, sheetModifiers(data))).toEqual([]); // blank box: nothing said or applied
    const none = wizard('Shields');
    const mods = sheetModifiers(none);
    expect(sheetRollReasons(none, { kind: 'save', ability: 'dex' }, mods)).toEqual([{ label: 'Leather (not proficient)', effect: 'dis' }]);
    expect(sheetRollReasons(none, { kind: 'check', ability: 'str', skill: 'athletics' }, mods)).toEqual([{ label: 'Leather (not proficient)', effect: 'dis' }]);
    expect(sheetRollReasons(none, { kind: 'save', ability: 'wis' }, mods)).toEqual([]);
    expect(unproficientArmor(none)).toEqual(['Leather']);
    expect(unproficientArmor(wizard('Light armor'))).toEqual([]);
  });
  it('reads a flat proficiency list as the character builder writes it', () => {
    expect(unproficientArmor({ proficienciesAndLanguages: ['Shields', 'Common'], inventory: [worn({ name: 'Leather' })] })).toEqual(['Leather']);
    expect(unproficientArmor({ proficienciesAndLanguages: ['Daggers', 'Common'], inventory: [worn({ name: 'Leather' })] })).toEqual([]);
  });
  it('reads past a note in brackets, as the SRD writes a druid\'s shields', () => {
    const druid = { proficienciesAndLanguages: ['Light armor', 'Medium armor', 'Shields (druids will not wear armor or use shields made of metal)'], inventory: [worn({ name: 'Wooden shield', armor: { kind: 'shield', base: 2 } })] };
    expect(unproficientArmor(druid)).toEqual([]);
  });
  it('reads "Light and medium armor" as both, and a row switched off (effectsOff) blocks nothing', () => {
    const cleric = (armor: string, row: object = {}) => ({ proficiencies: { armor }, inventory: [worn({ name: 'Scale Mail', ...row })] });
    expect(unproficientArmor(cleric('Light and medium armor, shields'))).toEqual([]);
    expect(unproficientArmor(cleric('Light armor'))).toEqual(['Scale Mail']);
    const off = cleric('Light armor', { effectsOff: true });
    expect(unproficientArmor(off)).toEqual([]);
    expect(sheetRollReasons(off, { kind: 'save', ability: 'dex' }, sheetModifiers(off))).toEqual([]);
  });
  it('hinders every attack roll, which names no ability on the sheet', () => {
    const none = wizard('Shields');
    expect(sheetRollReasons(none, { kind: 'attack' }, sheetModifiers(none))).toEqual([{ label: 'Leather (not proficient)', effect: 'dis' }]);
  });
    it('says nothing while the armor is not worn', () => {
    expect(unproficientArmor({ proficiencies: { armor: 'Shields' }, inventory: [{ name: 'Leather' }] })).toEqual([]);
  });
});

describe('heavy armor and Stealth', () => {
  it('plate at Strength 13 takes 10 feet off the speed, at 15 it does not', () => {
    const at = (score: number) => fifthEditionSpeedBreakdown({ baseSpeed: 30, stats: { strength: { score, modifier: 0 } }, inventory: [worn({ name: 'Plate' })] })!.total;
    expect(at(13)).toBe(20);
    expect(at(15)).toBe(30);
  });
  it('a dwarf keeps its speed in heavy armor without the Strength (SRD 5.1, Dwarf)', () => {
    const of = (race: string) => fifthEditionSpeedBreakdown({ race, baseSpeed: 25, stats: { strength: { score: 10, modifier: 0 } }, inventory: [worn({ name: 'Plate' })] })!.total;
    expect([of('Hill Dwarf'), of('dwarf'), of('Human')]).toEqual([25, 25, 15]);
  });
  it('chain mail gives disadvantage on Stealth, leather does not', () => {
    const chain = { inventory: [worn({ name: 'Chain Mail' })] };
    expect(sheetRollReasons(chain, { kind: 'check', ability: 'dex', skill: 'stealth' }, sheetModifiers(chain))).toEqual([{ label: 'Chain Mail', effect: 'dis' }]);
    expect(sheetRollReasons(chain, { kind: 'check', ability: 'dex', skill: 'acrobatics' }, sheetModifiers(chain))).toEqual([]);
    const leather = { inventory: [worn({ name: 'Leather' })] };
    expect(sheetRollReasons(leather, { kind: 'check', ability: 'dex', skill: 'stealth' }, sheetModifiers(leather))).toEqual([]);
    expect(armorDrawbacks({}, { name: 'Odd mail', armor: { kind: 'medium', base: 14, stealthDisadvantage: true } }).stealth).toBe(true);
    // A row stored with armor data before the flag existed reads it from the SRD table by name; Mithral is not the table's.
    expect(armorDrawbacks({}, { name: 'Chain Mail', armor: { kind: 'heavy', base: 16, strengthReq: 13 } }).stealth).toBe(true);
    expect(armorDrawbacks({}, { name: 'Mithral Armor (Chain Mail)', armor: { kind: 'heavy', base: 16 } }).stealth).toBe(false);
  });
});

describe('library data on inventory rows', () => {
  type Template = { id: string; kind: string; subtype: string | null; damage: string | null; properties: string[]; bonus: number | null; stealthDisadvantage: boolean };
  const template: Template = { id: 'l', kind: 'weapon', subtype: 'Martial melee weapon', damage: '1d8 slashing', properties: ['Versatile (1d10)'], bonus: null, stealthDisadvantage: false };
  it('copies kind, subtype, damage and properties; a weapon bonus but never an armor one', () => {
    expect(itemRowData(template)).toEqual({ kind: 'weapon', subtype: 'Martial melee weapon', damage: '1d8 slashing', properties: ['Versatile (1d10)'] });
    expect(itemRowData({ ...template, bonus: 2 }).bonus).toBe(2);
    expect(itemRowData({ ...template, kind: 'armor', bonus: 1 })).not.toHaveProperty('bonus');
  });
  it('backfills a linked row once, from the base of a variant, and leaves a broken link alone', () => {
    const templates = new Map<string, Template>([['l', template], ['chain', { ...template, id: 'chain', kind: 'armor', subtype: 'Heavy armor', damage: null, properties: [], stealthDisadvantage: true }]]);
    const row = { name: '+1 Longsword', libraryItemId: 'l', libraryBonus: 1 };
    const filled = backfillInventoryRow(row, templates);
    expect(filled).toMatchObject({ kind: 'weapon', damage: '1d8 slashing', bonus: 1 });
    expect(backfillInventoryRow(filled, templates)).toBe(filled);
    expect(backfillInventoryRow({ name: 'Lost', libraryItemId: 'gone' }, templates)).toEqual({ name: 'Lost', libraryItemId: 'gone' });
    const adamantine = backfillInventoryRow({ name: 'Adamantine Armor (Chain Mail)', libraryItemId: 'x', libraryBaseItemId: 'chain', armor: { kind: 'heavy', base: 16 } }, templates);
    expect(adamantine).toMatchObject({ kind: 'armor', armor: { kind: 'heavy', base: 16, stealthDisadvantage: true } });
    const mithral = backfillInventoryRow({ name: 'Mithral Armor (Chain Mail)', libraryItemId: 'x', libraryBaseItemId: 'chain', armor: { kind: 'heavy', base: 16 } }, templates);
    expect(mithral.armor).toEqual({ kind: 'heavy', base: 16 });
    expect(backfillSheetInventory({ inventory: [row, { name: 'Rope' }] }, templates).changed).toBe(1);
  });
});
