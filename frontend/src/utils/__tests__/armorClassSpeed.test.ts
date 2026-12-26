// Added for Mistwarden on 2026-12-12.
/** Armor Class and speed worked out from the sheet, and a typed number always winning. */
import { describe, it, expect } from 'vitest';
import { armorOf, fifthEditionArmorClass, fifthEditionArmorClassBreakdown, fifthEditionSpeed, fifthEditionSpeedBreakdown } from '../rules/fifthEdition';
import { followSheet, settleDerivedStats, toggleEquip, typeStat } from '../sheetMechanics';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const sheet = (over: Record<string, unknown> = {}) => ({
  class: 'Fighter', level: 1,
  stats: { strength: stat(12), dexterity: stat(16), constitution: stat(14), intelligence: stat(10), wisdom: stat(14), charisma: stat(8) },
  ...over,
}) as unknown as FifthEditionCharacterData;
const worn = (name: string, armor: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ name, equipped: true, armor, ...extra });
const total = (data: unknown) => fifthEditionArmorClassBreakdown(data).total;

describe('armor class', () => {
  it('is 10 plus Dexterity unarmored', () => expect(total(sheet())).toBe(13));
  it('adds the whole Dexterity modifier to light armor', () => {
    expect(total(sheet({ inventory: [worn('Leather', { kind: 'light', base: 11 })] }))).toBe(14);
  });
  it('caps Dexterity at 2 in medium armor, and takes it as it is below that', () => {
    const medium = [worn('Scale mail', { kind: 'medium', base: 14 })];
    expect(total(sheet({ inventory: medium }))).toBe(16);
    expect(total(sheet({ inventory: medium, stats: { ...sheet().stats, dexterity: stat(8) } }))).toBe(13);
  });
  it('gives heavy armor no Dexterity', () => {
    expect(total(sheet({ inventory: [worn('Chain mail', { kind: 'heavy', base: 16 })] }))).toBe(16);
    expect(fifthEditionArmorClassBreakdown(sheet({ inventory: [worn('Chain mail', { kind: 'heavy', base: 16 })] })).terms.map((t) => t.label)).toEqual(['Chain mail']);
  });
  it('adds a shield, and a magic bonus on armor', () => {
    expect(total(sheet({ inventory: [worn('Leather', { kind: 'light', base: 11, bonus: 1 }), worn('Shield', { kind: 'shield', base: 2 })] }))).toBe(17);
  });
  it('counts only what is equipped, and attuned where the item asks for it', () => {
    const inventory = [
      { name: 'Chain mail', armor: { kind: 'heavy', base: 16 } },
      worn('Mithral', { kind: 'medium', base: 15 }, { requiresAttunement: true, attuned: false }),
    ];
    expect(total(sheet({ inventory }))).toBe(13);
    expect(total(sheet({ inventory: [{ ...inventory[1], attuned: true }] }))).toBe(17);
  });
  it('takes the better of two body armors', () => {
    expect(total(sheet({ inventory: [worn('Leather', { kind: 'light', base: 11 }), worn('Chain mail', { kind: 'heavy', base: 16 })] }))).toBe(16);
  });
  it('adds Constitution to an unarmored Barbarian, shield or not', () => {
    const barbarian = sheet({ class: 'Barbarian', classes: [{ name: 'Barbarian', level: 3 }] });
    expect(total(barbarian)).toBe(15);
    expect(total({ ...barbarian, inventory: [worn('Shield', { kind: 'shield', base: 2 })] })).toBe(17);
    expect(total({ ...barbarian, inventory: [worn('Leather', { kind: 'light', base: 11 })] })).toBe(14);
  });
  it('adds Wisdom to an unarmored Monk, but not with a shield', () => {
    const monk = sheet({ class: 'Monk', classes: [{ name: 'Monk', level: 3 }] });
    expect(total(monk)).toBe(15);
    expect(total({ ...monk, inventory: [worn('Shield', { kind: 'shield', base: 2 })] })).toBe(15);
  });
  it('reads the class line where the sheet has no class levels', () => {
    expect(total(sheet({ class: 'Barbarian' }))).toBe(15);
  });
  it('adds the bonus of an active effect', () => {
    expect(total(sheet({ activeEffects: [{ id: 'a', name: 'Shield', acBonus: 5 }, { id: 'b', name: 'Bless' }] }))).toBe(18);
  });
  it('reads armor from a library row only where it reads plainly', () => {
    expect(armorOf({ kind: 'armor', subtype: 'Light Armor', armorClass: '11 + Dex modifier', strengthReq: null })).toEqual({ kind: 'light', base: 11 });
    expect(armorOf({ kind: 'armor', subtype: 'Heavy Armor', armorClass: '16', strengthReq: 13 })).toEqual({ kind: 'heavy', base: 16, strengthReq: 13 });
    expect(armorOf({ kind: 'shield', subtype: null, armorClass: '+2', strengthReq: null })).toEqual({ kind: 'shield', base: 2 });
    expect(armorOf({ kind: 'armor', subtype: null, armorClass: '16', strengthReq: null })).toBeUndefined();
    expect(armorOf({ kind: 'wondrous', subtype: null, armorClass: '+1', strengthReq: null })).toBeUndefined();
    // Magic armor and odd formats give nothing: no guess at a base, and no text read for a bonus.
    for (const [kind, subtype, armorClass] of [
      ['armor', 'Armor (plate)', null], ['armor', 'Armor (plate)', '18'], ['armor', 'Light Armor', '16'], ['armor', 'Heavy Armor', '16 + Dex modifier'],
      ['armor', 'Medium Armor', '14 + Dex modifier'], ['armor', 'Light Armor', '11 + Dex modifier, +1 AC'], ['armor', 'Medium Armor', '14 + Dex modifier (max 3)'],
      ['armor', 'Heavy Armor', 'AC 16'], ['shield', 'Armor (shield)', null], ['shield', 'Shield', '+2 (rare +3)'], ['shield', 'Shield', '2'],
    ] as const) {
      expect(armorOf({ kind, subtype, armorClass, strengthReq: null }), `${kind} / ${subtype} / ${armorClass}`).toBeUndefined();
    }
  });
});

describe('manual wins', () => {
  const inventory = [worn('Leather', { kind: 'light', base: 11 })];
  it('treats every stored number on a sheet without a mode as typed, equal to the computed one or not', () => {
    expect(fifthEditionArmorClass(sheet({ inventory, armorClass: 17 }))).toMatchObject({ value: 17, mode: 'manual' });
    expect(fifthEditionArmorClass(sheet({ inventory, armorClass: 17 })).computed?.total).toBe(14);
    expect(fifthEditionArmorClass(sheet({ inventory, armorClass: 14 }))).toMatchObject({ value: 14, mode: 'manual' });
    expect(fifthEditionArmorClass(sheet({ armorClass: 13 }))).toMatchObject({ value: 13, mode: 'manual' });
  });
  it('follows the sheet only where the mode says computed, whatever is stored', () => {
    expect(fifthEditionArmorClass(sheet({ inventory, armorClass: 99, acMode: 'computed' })).value).toBe(14);
  });
  it('keeps a typed number under an explicit manual mode even when it matches', () => {
    expect(fifthEditionArmorClass(sheet({ inventory, armorClass: 14, acMode: 'manual' })).mode).toBe('manual');
  });
  it('never touches a typed number, with or without a mode, when armor changes', () => {
    const before = sheet({ inventory: [{ name: 'Leather', armor: { kind: 'light', base: 11 } }], armorClass: 13 });
    expect(settleDerivedStats(toggleEquip(before, 0))).toEqual(toggleEquip(before, 0));
    const typed = { ...before, acMode: 'manual' as const };
    expect(settleDerivedStats(toggleEquip(typed, 0)).armorClass).toBe(13);
  });
  it('writes the new number where the sheet follows', () => {
    const before = sheet({ inventory: [{ name: 'Leather', armor: { kind: 'light', base: 11 } }], armorClass: 13, acMode: 'computed' });
    expect(settleDerivedStats(toggleEquip(before, 0))).toMatchObject({ armorClass: 14, acMode: 'computed' });
  });
  it('Use computed drops the typed number for the worked-out one', () => {
    const typed = sheet({ inventory, armorClass: 17, acMode: 'manual' });
    expect(followSheet(typed, 'armorClass')).toMatchObject({ armorClass: 14, acMode: 'computed' });
  });
});

describe('armor in use without armor data', () => {
  // Not an SRD armor name: a "Chain mail" row without data now reads as the SRD's (srdArmorByName).
  const chain = [{ name: 'Mithral Armor', equipped: true, notes: 'AC 16' }];
  it('is flagged, by the name or the AC in the notes, only while worn', () => {
    expect(fifthEditionArmorClass(sheet({ inventory: chain })).incomplete).toBe(true);
    expect(fifthEditionArmorClass(sheet({ inventory: [{ name: 'Mystery', equipped: true, notes: 'AC 14 + Dex modifier' }] })).incomplete).toBe(true);
    expect(fifthEditionArmorClass(sheet({ inventory: [{ ...chain[0], equipped: false }] })).incomplete).toBe(false);
    expect(fifthEditionArmorClass(sheet({ inventory: [{ name: 'Rope', equipped: true }] })).incomplete).toBe(false);
    expect(fifthEditionArmorClass(sheet({ inventory: [worn('Chain mail', { kind: 'heavy', base: 16 })] })).incomplete).toBe(false);
    expect(fifthEditionArmorClass(sheet({ inventory: [{ name: 'Chain mail', equipped: true, notes: 'AC 16' }] }))).toMatchObject({ incomplete: false, computed: { total: 16 } });
  });
  it('refuses Use computed', () => {
    expect(() => followSheet(sheet({ inventory: chain, armorClass: 16, acMode: 'manual' }), 'armorClass')).toThrow(/no armor data/);
  });
});

describe('speed', () => {
  const heavy = [worn('Plate', { kind: 'heavy', base: 18, strengthReq: 15 })];
  it('is the base speed', () => expect(fifthEditionSpeedBreakdown(sheet({ baseSpeed: 30 }))?.total).toBe(30));
  it('has no computed value without a base speed', () => {
    expect(fifthEditionSpeedBreakdown(sheet({ speed: 30 }))).toBeNull();
    expect(fifthEditionSpeed(sheet({ speed: 30 }))).toMatchObject({ value: 30, mode: 'manual', computed: null });
  });
  it('loses 10 feet in armor whose Strength requirement is not met', () => {
    expect(fifthEditionSpeedBreakdown(sheet({ baseSpeed: 30, inventory: heavy }))?.total).toBe(20);
    expect(fifthEditionSpeedBreakdown(sheet({ baseSpeed: 30, inventory: heavy, stats: { ...sheet().stats, strength: stat(15) } }))?.total).toBe(30);
  });
  it('does not lose speed for armor taken off or without a requirement', () => {
    expect(fifthEditionSpeedBreakdown(sheet({ baseSpeed: 30, inventory: [{ ...heavy[0], equipped: false }] }))?.total).toBe(30);
    expect(fifthEditionSpeedBreakdown(sheet({ baseSpeed: 30, inventory: [worn('Leather', { kind: 'light', base: 11 })] }))?.total).toBe(30);
  });
  it('keeps a typed speed that differs, and follows the sheet when told to', () => {
    const typed = sheet({ baseSpeed: 30, speed: 40 });
    expect(fifthEditionSpeed(typed)).toMatchObject({ value: 40, mode: 'manual' });
    expect(followSheet(typed, 'speed')).toMatchObject({ speed: 30, speedMode: 'computed' });
  });
});

describe('a ring or cloak with a flat bonus', () => {
  const ring = (extra: Record<string, unknown> = {}) => ({ name: 'Ring of Protection', equipped: true, acBonus: 1, ...extra });
  it('adds while equipped, and attuned where it asks', () => {
    expect(total(sheet({ inventory: [ring()] }))).toBe(14);
    expect(total(sheet({ inventory: [ring({ equipped: false })] }))).toBe(13);
    expect(total(sheet({ inventory: [ring({ requiresAttunement: true })] }))).toBe(13);
    expect(total(sheet({ inventory: [ring({ requiresAttunement: true, attuned: true })] }))).toBe(14);
  });
  it('is a term of its own beside the armor', () => {
    const terms = fifthEditionArmorClassBreakdown(sheet({ inventory: [worn('Leather', { kind: 'light', base: 11 }), ring()] })).terms;
    expect(terms[terms.length - 1]).toEqual({ label: 'Ring of Protection', amount: 1, kind: 'item', key: 'ring' });
  });
});

describe('class movement (SRD 5.1, Barbarian and Monk)', () => {
  const base = { baseSpeed: 30 };
  const speed = (over: Record<string, unknown>) => fifthEditionSpeedBreakdown(sheet({ ...base, ...over }))?.total;
  it('gives a Barbarian 10 feet from 5th level, unless in heavy armor', () => {
    expect(speed({ class: 'Barbarian', level: 4 })).toBe(30);
    expect(speed({ class: 'Barbarian', level: 5 })).toBe(40);
    expect(speed({ class: 'Barbarian', level: 5, inventory: [worn('Chain mail', { kind: 'heavy', base: 16 })] })).toBe(30);
    expect(speed({ class: 'Barbarian', level: 5, inventory: [worn('Scale mail', { kind: 'medium', base: 14 })] })).toBe(40);
  });
  it('gives a Monk its table from 2nd level, only without armor or a shield', () => {
    expect([1, 2, 5, 6, 10, 14, 17, 18, 20].map((level) => speed({ class: 'Monk', level }))).toEqual([30, 40, 40, 45, 50, 55, 55, 60, 60]);
    expect(speed({ class: 'Monk', level: 6, inventory: [worn('Shield', { kind: 'shield', base: 2 })] })).toBe(30);
    expect(speed({ class: 'Monk', level: 6, inventory: [worn('Leather', { kind: 'light', base: 11 })] })).toBe(30);
  });
  it('reads the level in a class from a multiclass sheet, and shows the term by its name', () => {
    const data = { classes: [{ name: 'Fighter', level: 3 }, { name: 'Monk', level: 6 }], level: 9 };
    expect(fifthEditionSpeedBreakdown(sheet({ ...base, ...data }))?.terms).toEqual([{ label: 'Base', amount: 30 }, { label: 'Unarmored Movement', amount: 15, kind: 'feature', key: 'class:monk' }]);
  });
});

describe('a number typed by hand', () => {
  it('stays through later changes, and refuses what is no whole number', () => {
    const typed = typeStat(sheet({ armorClass: 10, acMode: 'computed' }), 'armorClass', 19);
    expect(typed).toMatchObject({ armorClass: 19, acMode: 'manual' });
    expect(settleDerivedStats(typed)).toBe(typed);
    expect(typeStat(typed, 'speed', 0)).toMatchObject({ speed: 0, speedMode: 'manual' });
    expect(() => typeStat(typed, 'armorClass', 0)).toThrow(/1 or more/);
    expect(() => typeStat(typed, 'speed', 2.5)).toThrow(/whole number/);
  });
});
