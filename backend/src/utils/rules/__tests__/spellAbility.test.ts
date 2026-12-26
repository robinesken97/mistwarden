// Added for Mistwarden on 2026-12-25.
import fs from 'fs';
import path from 'path';
import { fifthEditionSpellAttackBonus, fifthEditionSpellSaveDC, spellcastingAbilityModifier } from '../fifthEdition';
import { castingClasses, sheetSpellAbility, sheetSpellsNamed, spellClass, withBestSpellAbility, withNamedSpellAbility, withSpellAbility, type AbilitySpell } from '../spellAbility';
import { collectModifiers, deriveAttacks } from '../effects';
import { srdSpellEffect } from '../effects/srdSpells';

const root = path.resolve(__dirname, '../../../../..');
const read = (rel: string) => fs.readFileSync(path.join(root, rel), 'utf8');

interface Case { name: string; sheet: string; spell: AbilitySpell & { name: string; librarySpellId?: string }; ability: string; dc: number; attack: number }
const table = JSON.parse(read('frontend/src/utils/__tests__/fixtures/spellAbility.json')) as {
  library: Record<string, string[]>;
  sheets: Record<string, { classes: Array<{ name: string; level: number }>; casting: { class: string; ability: string } }>;
  cases: Case[];
};
const stats = { strength: { score: 10 }, intelligence: { score: 18 }, wisdom: { score: 14 }, charisma: { score: 12 } };
const sheetOf = (key: string, spells: unknown[] = [], over: Record<string, unknown> = {}) => {
  const { classes, casting } = table.sheets[key];
  return { level: 6, class: classes.map((c) => c.name).join(' / '), classes, stats, spellcasting: { ...casting, spells }, ...over };
};
const numbers = (sheet: unknown) => [sheetSpellAbility(sheet), fifthEditionSpellSaveDC(sheet), fifthEditionSpellAttackBonus(sheet)];

it('is the same file on the server and the client', () => {
  expect(read('frontend/src/utils/rules/spellAbility.ts')).toBe(read('backend/src/utils/rules/spellAbility.ts'));
});

describe('the ability a spell is cast with', () => {
  it.each(table.cases)('$name', ({ sheet: key, spell, ability, dc, attack }) => {
    const sheet = sheetOf(key, [spell]);
    expect(numbers(withSpellAbility(sheet, spell, table.library[spell.librarySpellId ?? '']))).toEqual([ability, dc, attack]);
    // Asked for by name and id, as a request to the server names it.
    const found = sheetSpellsNamed(sheet, { name: spell.name, id: spell.librarySpellId });
    expect(numbers(withNamedSpellAbility(sheet, found, found.map((s) => table.library[s.librarySpellId ?? ''])))).toEqual([ability, dc, attack]);
  });

  const ABILITIES = { Bard: 'charisma', Cleric: 'wisdom', Druid: 'wisdom', Paladin: 'charisma', Ranger: 'wisdom', Sorcerer: 'charisma', Warlock: 'charisma', Wizard: 'intelligence', Barbarian: '', Fighter: '', Monk: '', Rogue: '' };
  it.each(Object.entries(ABILITIES).flatMap(([name, own]) => [own, 'strength'].map((ability) => [name, ability] as const)))('leaves a %s alone with the ability "%s" as it is', (name, ability) => {
    const sheet = { level: 6, class: name, classes: [{ name, level: 6 }], stats, spellcasting: { class: name, ability } };
    for (const spell of [{}, { class: name }, { class: 'Wizard' }, { fromChoice: { feature: 'class:warlock:pact boon' } }]) expect(withSpellAbility(sheet, spell, ['Wizard', name])).toBe(sheet);
    expect(withBestSpellAbility(sheet)).toBe(sheet);
    expect(spellClass(sheet, { class: name })).toBeUndefined();
  });
});

describe('a class the table does not know', () => {
  const sheet = (row: object) => ({ ...sheetOf('clericFirst', [row]), classes: [{ name: 'Cleric', level: 3 }, { name: 'Mystic', level: 3 }] });
  it('has the ability its spells were written with, for its other spells too', () => {
    const own = sheet({ name: 'Mage Hand', class: 'Mystic', ability: 'int' });
    expect(castingClasses(own)).toEqual([{ name: 'Cleric', ability: 'wis' }, { name: 'Mystic', ability: 'int' }]);
    expect(sheetSpellAbility(withSpellAbility(own, { class: 'Mystic' }))).toBe('int');
    expect(sheetSpellAbility(withSpellAbility(sheet({ name: 'Mage Hand', class: 'Mystic' }), { class: 'Mystic' }))).toBe('wis');
  });
});

describe('one name with two abilities', () => {
  const tiefling = { ...sheetOf('wizardFirst', [{ name: 'Darkness', level: 2, class: 'Wizard' }]), race: 'Tiefling', featuresAndTraits: [{ name: 'Infernal Legacy' }] };
  const dc = (wanted?: 'cha' | 'int' | 'str') => { const found = sheetSpellsNamed(tiefling, { name: 'darkness' }); return fifthEditionSpellSaveDC(withNamedSpellAbility(tiefling, found, [], wanted)); };
  it('is the one asked for, the sheet\'s where none was, and never one the sheet lacks', () => {
    expect(dc('cha')).toBe(12);
    expect(dc('int')).toBe(15);
    expect(dc()).toBe(15);
    expect(dc('str')).toBe(15);
  });
  it('is the feature\'s where the sheet has no other', () => {
    const found = sheetSpellsNamed(tiefling, { name: 'Hellish Rebuke' });
    expect(fifthEditionSpellSaveDC(withNamedSpellAbility(tiefling, found, []))).toBe(12);
  });
});

it('casts from an item with the best ability of its casting classes, the sheet\'s where they tie', () => {
  expect(spellcastingAbilityModifier(withBestSpellAbility(sheetOf('clericFirst')))).toBe(4);
  expect(spellcastingAbilityModifier(withBestSpellAbility(sheetOf('pactCleric')))).toBe(2);
  expect(withBestSpellAbility(sheetOf('wizardFirst'))).toMatchObject({ spellcasting: { ability: 'intelligence' } });
  expect(spellcastingAbilityModifier(withBestSpellAbility(sheetOf('wizardFighter')))).toBe(2);
});

it.each(['Paladin', 'Ranger'])('a %s casts from its 2nd level: before it, an item too is cast with the other class\'s ability', (name) => {
  const sheet = (level: number) => ({ level: 3 + level, classes: [{ name: 'Cleric', level: 3 }, { name, level }], stats: { wisdom: { score: 14 }, charisma: { score: 18 } }, spellcasting: { class: 'Cleric', ability: 'wisdom' } });
  expect(castingClasses(sheet(1)).map((c) => c.name)).toEqual(['Cleric']);
  expect(castingClasses(sheet(2)).map((c) => c.name)).toEqual(['Cleric', name]);
  expect(numbers(withBestSpellAbility(sheet(1)))).toEqual(['wis', 12, 4]);
  // Named by the sheet, it still casts nothing: not with the higher Charisma, not for a row of its own.
  const named = { ...sheet(1), spellcasting: { class: name, ability: 'charisma' } };
  expect(numbers(withBestSpellAbility(named))).toEqual(['wis', 12, 4]);
  expect(numbers(withSpellAbility(named, { class: name }))).toEqual(['wis', 12, 4]);
});

describe('Spiritual Weapon', () => {
  const attack = (sheet: unknown) => deriveAttacks(sheet, collectModifiers({ sheet, applied: [srdSpellEffect('Spiritual Weapon')!] })).find((a) => a.name === 'Spiritual Weapon');
  it.each([
    ['Wisdom for a cleric and wizard', 'wizardFirst', 5],
    ['the sheet\'s own for a caster of one class', 'wizardOnly', 7],
    ['the ability changed by hand', 'changedByHand', 4],
  ])('is made with %s', (_name, key, bonus) => expect(attack(sheetOf(key))).toMatchObject({ attackBonus: bonus }));
  it('is made with Wisdom where the sheet names no ability', () => {
    expect(attack({ ...sheetOf('clericFirst'), spellcasting: {} })).toMatchObject({ attackBonus: 5 });
  });
});
