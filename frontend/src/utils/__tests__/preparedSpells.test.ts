// Added for Mistwarden on 2026-12-12.
/** The most spells a prepared caster may prepare (SRD 5.1), its hand override, always-prepared spells, and the toggle that sets one. */
import { describe, it, expect } from 'vitest';
import { countsAsPrepared, fifthEditionPreparedMax, isPrepared, sheetClassLevels, spellIsToPrepare, srdArmorByName } from '../rules/fifthEdition';
import { addEffect, setPrepared } from '../sheetMechanics';
import { fifthEditionArmorClassBreakdown } from '../rules/fifthEdition';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

const stat = (score: number) => ({ score, modifier: Math.floor((score - 10) / 2) });
const sheet = (over: Record<string, unknown> = {}) => ({
  class: 'Wizard', level: 5,
  stats: { strength: stat(8), dexterity: stat(14), constitution: stat(12), intelligence: stat(16), wisdom: stat(14), charisma: stat(12) },
  ...over,
}) as unknown as FifthEditionCharacterData;
const classes = (...list: Array<[string, number]>) => ({ classes: list.map(([name, level]) => ({ name, level })) });
const max = (data: unknown, edition?: string) => fifthEditionPreparedMax(data, edition).max;

describe('whether one spell is to prepare', () => {
  const both = sheet(classes(['Cleric', 3], ['Sorcerer', 4]));
  const fighter = sheet(classes(['Cleric', 3], ['Fighter', 4]));
  it.each([
    ['any spell of a single prepared caster', sheet(classes(['Cleric', 3])), undefined, undefined, true],
    ['a row that names a prepared class', both, 'Cleric', ['Sorcerer'], true],
    ['a row that names a class that knows its spells', both, 'Sorcerer', ['Cleric'], false],
    ["a spell on the prepared class's list alone", both, undefined, ['Cleric', 'Druid'], true],
    ["a spell on the known class's list alone", both, undefined, ['Sorcerer'], false],
    ['a spell on both lists (unclear)', both, undefined, ['Cleric', 'Sorcerer'], false],
    ['a spell with no list beside a class that knows its spells (unclear)', both, undefined, undefined, false],
    ["a fighter's spell from another list", fighter, undefined, ['Wizard'], false],
    ['two prepared casters', sheet(classes(['Cleric', 3], ['Wizard', 4])), undefined, undefined, true],
    ['a sheet without a class (unclear)', sheet({ class: '' }), undefined, undefined, false],
  ])('%s', (_, data, row, lists, to) => expect(spellIsToPrepare(data, row, lists)).toBe(to));
  it('is every spell under the 2024 rules', () => expect(spellIsToPrepare(both, 'Sorcerer', undefined, '2024')).toBe(true));
});

describe('the maximum of prepared spells, per class', () => {
  it('is Intelligence modifier + wizard level for a Wizard', () => expect(max(sheet(classes(['Wizard', 5])))).toBe(8));
  it('is Wisdom modifier + class level for a Cleric and a Druid', () => {
    expect(max(sheet(classes(['Cleric', 4])))).toBe(6);
    expect(max(sheet(classes(['Druid', 7])))).toBe(9);
  });
  it('is Charisma modifier + half the paladin level, rounded down', () => {
    expect(max(sheet(classes(['Paladin', 5])))).toBe(3);
    expect(max(sheet(classes(['Paladin', 4])))).toBe(3);
    expect(max(sheet(classes(['Paladin', 9])))).toBe(5);
  });
  it('names its terms, which add up to the number', () => {
    const { computed } = fifthEditionPreparedMax(sheet(classes(['Wizard', 5])));
    expect(computed?.terms).toEqual([{ label: 'Wizard level', amount: 5 }, { label: 'Intelligence', amount: 3, kind: 'ability', key: 'intelligence' }]);
    expect(computed?.total).toBe(8);
  });
  it('is at least one, shown as a term so the terms still add up', () => {
    const weak = sheet({ ...classes(['Wizard', 1]), stats: { ...sheet().stats, intelligence: stat(1) } });
    const { computed, max: value } = fifthEditionPreparedMax(weak);
    expect(value).toBe(1);
    expect(computed?.terms.reduce((sum, t) => sum + t.amount, 0)).toBe(1);
    expect(computed?.terms[computed.terms.length - 1].label).toMatch(/^Minimum of one/);
    expect(max(sheet({ ...classes(['Paladin', 2]), stats: { ...sheet().stats, charisma: stat(6) } }))).toBe(1);
  });
  it('reads a sheet that keeps only a class line', () => {
    expect(max(sheet({ class: 'Cleric', level: 3 }))).toBe(5);
    expect(sheetClassLevels(sheet({ class: 'Fighter 3 / Wizard 2', level: 5 }))).toEqual([{ name: 'Fighter', level: 3 }, { name: 'Wizard', level: 2 }]);
  });
});

describe('multiclass', () => {
  it('works each prepared class out on its own and adds them', () => {
    const data = sheet(classes(['Wizard', 3], ['Cleric', 2], ['Fighter', 4]));
    // Wizard 3 + Int 3, Cleric 2 + Wis 2.
    expect(max(data)).toBe(10);
    expect(fifthEditionPreparedMax(data).computed?.terms.map((t) => t.label)).toEqual(['Wizard level', 'Intelligence', 'Cleric level', 'Wisdom']);
  });
  it('takes the minimum of one for each class', () => {
    const data = sheet({ ...classes(['Wizard', 1], ['Paladin', 2]), stats: { ...sheet().stats, intelligence: stat(1), charisma: stat(6) } });
    expect(max(data)).toBe(2);
  });
  // SRD 5.1, Paladin: Spellcasting comes at 2nd level.
  it('leaves a paladin of 1st level out, who has no spells yet', () => {
    expect(max(sheet(classes(['Paladin', 1], ['Cleric', 5])))).toBe(7);
    expect(fifthEditionPreparedMax(sheet(classes(['Paladin', 1]))).computed).toBeNull();
    expect(spellIsToPrepare(sheet(classes(['Ranger', 1], ['Cleric', 3])), undefined, ['Cleric', 'Ranger'])).toBe(true);
  });
  it('leaves a known-spell class out of the sum', () => expect(max(sheet(classes(['Cleric', 4], ['Sorcerer', 3])))).toBe(6));
});

describe('known-spell casters', () => {
  it.each(['Bard', 'Sorcerer', 'Warlock', 'Ranger'])('gives a %s no maximum and nothing to prepare (2014)', (name) => {
    const limit = fifthEditionPreparedMax(sheet(classes([name, 5])));
    expect(limit).toMatchObject({ prepares: false, max: undefined, computed: null });
  });
  it('still prepares for a character whose classes the sheet does not know', () => {
    expect(fifthEditionPreparedMax(sheet({ class: 'Homebrew Mystic' }))).toMatchObject({ prepares: true, max: undefined });
  });
});

describe('the hand maximum', () => {
  it('an absent mode follows the classes, so an old sheet shows a maximum without being written', () => {
    expect(fifthEditionPreparedMax(sheet(classes(['Wizard', 5])))).toMatchObject({ mode: 'computed', max: 8 });
  });
  it('manual uses the typed number and keeps the classes as what could be worked out', () => {
    const limit = fifthEditionPreparedMax(sheet({ ...classes(['Wizard', 5]), preparedMaxMode: 'manual', preparedMax: 12 }));
    expect(limit).toMatchObject({ mode: 'manual', max: 12 });
    expect(limit.computed?.total).toBe(8);
  });
  it('manual without a number has no maximum', () => {
    expect(max(sheet({ ...classes(['Wizard', 5]), preparedMaxMode: 'manual' }))).toBeUndefined();
  });
  it('a computed mode on a class the sheet cannot work out falls to the typed number', () => {
    expect(fifthEditionPreparedMax(sheet({ class: 'Homebrew Mystic', preparedMaxMode: 'computed', preparedMax: 4 }))).toMatchObject({ mode: 'manual', max: 4 });
  });
  it('the 2024 edition has no table here: every caster prepares, and the maximum is the typed one', () => {
    expect(fifthEditionPreparedMax(sheet(classes(['Wizard', 5])), '2024')).toMatchObject({ prepares: true, max: undefined, computed: null });
    expect(fifthEditionPreparedMax(sheet({ ...classes(['Bard', 5]), preparedMax: 9 }), '2024')).toMatchObject({ prepares: true, max: 9, mode: 'manual' });
  });
});

describe('what counts toward the maximum', () => {
  const spell = (level: number, over: Record<string, unknown> = {}) => ({ name: `Spell ${level}`, level, prepared: false, ritual: false, concentration: false, ...over });
  it('counts a levelled prepared spell, never a cantrip or an always-prepared one', () => {
    expect(countsAsPrepared(spell(1, { prepared: true }))).toBe(true);
    expect(countsAsPrepared(spell(0, { prepared: true }))).toBe(false);
    expect(countsAsPrepared(spell(2, { prepared: true, alwaysPrepared: true }))).toBe(false);
    expect(countsAsPrepared(spell(2, { alwaysPrepared: true }))).toBe(false);
    expect(countsAsPrepared(spell(2))).toBe(false);
  });
  it('shows an always-prepared spell as prepared', () => {
    expect(isPrepared(spell(2, { alwaysPrepared: true }))).toBe(true);
    expect(isPrepared(spell(2))).toBe(false);
  });
  it('allows going over the maximum: it is only a number to compare with', () => {
    const spells = Array.from({ length: 10 }, (_, i) => spell(1, { name: `S${i}`, prepared: true }));
    const data = sheet({ ...classes(['Wizard', 5]), spellcasting: { spells } });
    expect(spells.filter(countsAsPrepared).length).toBeGreaterThan(max(data)!);
  });
});

describe('setPrepared', () => {
  const data = () => sheet({ spellcasting: { spells: [
    { name: 'Fire Bolt', level: 0, prepared: false, ritual: false, concentration: false },
    { name: 'Shield', level: 1, prepared: false, ritual: false, concentration: false },
    { name: 'Bless', level: 1, prepared: true, alwaysPrepared: true, ritual: false, concentration: true },
  ] } });
  it('sets the state it is told, so applying it again changes nothing more', () => {
    const once = setPrepared(data(), 1, 'Shield', true);
    expect(once.spellcasting?.spells?.[1].prepared).toBe(true);
    expect(setPrepared(once, 1, 'Shield', true)).toBe(once);
    expect(setPrepared(once, 1, 'Shield', false).spellcasting?.spells?.[1].prepared).toBe(false);
  });
  it('leaves the other spells and the stored data alone, and refuses nothing for going over', () => {
    const next = setPrepared(data(), 1, 'Shield', true);
    expect(next.spellcasting?.spells?.[0]).toEqual(data().spellcasting?.spells?.[0]);
    expect(next.spellcasting?.spells?.[2]).toEqual(data().spellcasting?.spells?.[2]);
  });
  it('refuses a spell that is not the one tapped, a cantrip, and leaves an always-prepared spell as it is', () => {
    expect(() => setPrepared(data(), 1, 'Bless', true)).toThrow(/changed meanwhile/);
    expect(() => setPrepared(data(), 5, 'Shield', true)).toThrow(/changed meanwhile/);
    expect(() => setPrepared(data(), 0, 'Fire Bolt', true)).toThrow(/cantrip/);
    const locked = data();
    expect(setPrepared(locked, 2, 'Bless', false)).toBe(locked);
  });
});

describe('Mage Armor', () => {
  it('an effect added by that name sets the base 13, and one with its own numbers is left as it is', () => {
    const added = addEffect(sheet(), { id: 'a', name: ' Mage Armor ', until: 'long' });
    expect(added.activeEffects?.[0]).toMatchObject({ name: 'Mage Armor', acBase: 13 });
    expect(addEffect(sheet(), { id: 'b', name: 'Mage Armor', acBonus: 1 }).activeEffects?.[0].acBase).toBeUndefined();
    expect(addEffect(sheet(), { id: 'c', name: 'Bless' }).activeEffects?.[0].acBase).toBeUndefined();
  });
});

describe('armor by name', () => {
  it('reads the SRD armor and shield, and nothing else', () => {
    expect(srdArmorByName('Chain mail')).toEqual({ kind: 'heavy', base: 16, strengthReq: 13, stealthDisadvantage: true });
    expect(srdArmorByName('leather armor')).toEqual({ kind: 'light', base: 11 });
    expect(srdArmorByName('Studded Leather Armor')).toEqual({ kind: 'light', base: 12 });
    expect(srdArmorByName('a Shield')).toEqual({ kind: 'shield', base: 2 });
    // The druid's starting equipment names it so.
    expect(srdArmorByName('Wooden shield')).toEqual({ kind: 'shield', base: 2 });
    expect(srdArmorByName('Plate')).toEqual({ kind: 'heavy', base: 18, strengthReq: 15, stealthDisadvantage: true });
    expect(srdArmorByName('+1 chain mail')).toBeUndefined();
    expect(srdArmorByName('Shield of Faith')).toBeUndefined();
    expect(srdArmorByName('Dagger')).toBeUndefined();
  });
});

describe('Armor Class with Mage Armor, kept generic', () => {
  it('uses the effect base only without body armor, when it beats the usual one, and a shield still adds', () => {
    const effect = { id: 'a', name: 'Mage Armor', acBase: 13 };
    expect(fifthEditionArmorClassBreakdown(sheet({ activeEffects: [effect] })).total).toBe(15);
    expect(fifthEditionArmorClassBreakdown(sheet({ activeEffects: [effect], inventory: [{ name: 'Shield', equipped: true, armor: { kind: 'shield', base: 2 } }] })).total).toBe(17);
    expect(fifthEditionArmorClassBreakdown(sheet({ activeEffects: [effect], inventory: [{ name: 'Chain mail', equipped: true, armor: { kind: 'heavy', base: 16 } }] })).total).toBe(16);
    expect(fifthEditionArmorClassBreakdown(sheet({ activeEffects: [{ id: 'a', name: 'Weak', acBase: 8 }] })).total).toBe(12);
  });

  it('names magic armor by its name, then the bonus as a term of its own', () => {
    const terms = fifthEditionArmorClassBreakdown(sheet({ inventory: [{ name: '+1 Chain Mail', equipped: true, armor: { kind: 'heavy', base: 16 } }] })).terms;
    expect(terms.map((t) => t.label)).toEqual(['Chain Mail', 'Magic armor']);
  });
  it('a Barbarian with a higher Unarmored Defense keeps it over the effect base', () => {
    const barbarian = sheet({ ...classes(['Barbarian', 3]), stats: { ...sheet().stats, constitution: stat(20) }, activeEffects: [{ id: 'a', name: 'Mage Armor', acBase: 13 }] });
    expect(fifthEditionArmorClassBreakdown(barbarian).total).toBe(17);
  });
});
