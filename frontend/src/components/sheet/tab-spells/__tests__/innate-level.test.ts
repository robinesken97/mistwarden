// Added for Mistwarden on 2026-12-26.
/**
 * A `spell` modifier mapped before it kept a `level` (#236): the row takes the
 * level of the library spell of that name, never the cantrips' 0.
 */
import { describe, it, expect } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { SpellSummary } from '@/types/spells';
import { removeSpell } from '@/utils/sheetSpells';
import { levelGroups, levelOf, linkRows, spellsRows } from '../model';

const sheet = (spell: string, extra: object = {}) => ({
  level: 5,
  featuresAndTraits: [{ name: 'Old Legacy', effects: [{ name: 'Old Legacy', source: { kind: 'feature', name: 'Old Legacy' }, modifiers: [{ kind: 'spell', spell, noSlot: true }] }] }],
  spellcasting: {},
  ...extra,
}) as unknown as FifthEditionCharacterData;

const read = (data: FifthEditionCharacterData, library: Record<string, number> = {}) => spellsRows(data, linkRows(data).map((row) => {
  const name = (row as { byName?: string; name?: string }).byName ?? (row as { name: string }).name;
  return name in library ? ({ id: name, name, level: library[name] } as unknown as SpellSummary) : null;
}));
const titles = (rows: ReturnType<typeof read>) => levelGroups({}, rows, 'all').map((group) => group.title);

describe('an innate spell mapped without a level', () => {
  it('takes the level of the library spell of that name', () => {
    const rows = read(sheet('Hellish Rebuke'), { 'Hellish Rebuke': 1 });
    expect(rows[0]!.innate!.level).toBe(1);
    expect(levelOf(rows[0]!)).toBe(1);
    expect(titles(rows)).toEqual(['1st level']);
  });
  it('stands without a level where nothing knows the name, not under Cantrips', () => {
    const rows = read(sheet('Old Rite'));
    expect(rows[0]!.innate!.level).toBeUndefined();
    expect(titles(rows)).toEqual(['Other spells']);
  });
  it('is not hidden beside the sheet\'s own levelled spell of that name, and is beside its own cantrip', () => {
    const own = (name: string, level: number) => ({ spellcasting: { spells: [{ name, level, prepared: true, ritual: false, concentration: false }] } });
    expect(read(sheet('Mage Armor', own('Mage Armor', 1))).filter((row) => row.innate)).toHaveLength(1);
    expect(read(sheet('Mage Hand', own('Mage Hand', 0))).filter((row) => row.innate)).toHaveLength(0);
  });
});

describe('a feature\'s spell that may be cast with slots too', () => {
  const gift = (spell: object, extra: object = {}) => ({
    level: 5,
    featuresAndTraits: [{ name: 'Test Gift', effects: [{ name: 'Test Gift', source: { kind: 'feature', name: 'Test Gift' }, modifiers: [{ kind: 'spell', noSlot: true, uses: { max: 1, recharge: 'long' }, slotsToo: true, ...spell }] }] }],
    spellcasting: { slots: { 2: { total: 2, expended: 0 } } },
    ...extra,
  }) as unknown as FifthEditionCharacterData;
  const kinds = (data: FifthEditionCharacterData) => read(data).map((row) => (row.innate ? 'free' : row.slotsBy ?? 'own'));

  it('has a row for its free use and one for the slots, where the caster has slots', () => {
    expect(kinds(gift({ spell: 'Misty Step', level: 2 }))).toEqual(['free', 'Test Gift']);
    expect(kinds(gift({ spell: 'Misty Step', level: 2 }, { spellcasting: {} }))).toEqual(['free']);
    expect(kinds(gift({ spell: 'Misty Step', level: 2, slotsToo: undefined }))).toEqual(['free']);
  });
  it('takes no second slot row beside the sheet\'s own prepared spell', () => {
    const spells = [{ name: 'Misty Step', level: 2, prepared: true, ritual: false, concentration: false }];
    expect(kinds(gift({ spell: 'Misty Step', level: 2 }, { spellcasting: { spells, slots: { 2: { total: 2, expended: 0 } } } }))).toEqual(['own', 'free']);
  });
  it('keeps the row of a cantrip the player picked, though the sheet lists it: it holds the way to change it', () => {
    const spells = [{ name: 'Mage Hand', level: 0, prepared: true, ritual: false, concentration: false }];
    const data = gift({ pick: { id: 'cantrip', level: 0 }, level: 0, uses: undefined, slotsToo: undefined }, { spellcasting: { spells, innate: [{ key: 'test gift|cantrip', spell: 'Mage Hand', used: 0 }] } });
    expect(kinds(data)).toEqual(['own', 'free']);
  });
});

it('links a cantrip kept as a bare name to the library by its name', () => {
  const sheet = { spellcasting: { cantrips: ['Fire Bolt', 'Homemade'], spells: [{ name: 'Shield', level: 1, prepared: true, ritual: false, concentration: false }] } } as unknown as FifthEditionCharacterData;
  const asked = linkRows(sheet);
  const library = asked.map((row) => ('byName' in row && row.byName === 'Fire Bolt' ? { id: 'bolt', name: 'Fire Bolt', level: 0 } as SpellSummary : null));
  const rows = spellsRows(sheet, library);
  expect(rows.find((row) => row.spell.name === 'Fire Bolt')).toMatchObject({ linked: { id: 'bolt' }, spell: { level: 0, librarySpellId: 'bolt' } });
  expect(rows.find((row) => row.spell.name === 'Homemade')!.linked).toBeNull();
});

it('removes a cantrip kept as a bare name though the library knows it', () => {
  const sheet = { spellcasting: { cantrips: ['Fire Bolt', 'Light'], spells: [] } } as unknown as FifthEditionCharacterData;
  expect(removeSpell(sheet, -1, 'Fire Bolt', 'bolt').spellcasting!.cantrips).toEqual(['Light']);
  expect(() => removeSpell(sheet, -1, 'Shield', 'x')).toThrow();
});

it('a spell a feature casts without concentration asks for none, any other does', () => {
  const spells = ['Bless', 'Haste'].map((name) => ({ name, level: 1, prepared: true, ritual: false, concentration: true }));
  const effects = [{ name: 'Test Focus', source: { kind: 'feature', name: 'Test Focus' }, modifiers: [{ kind: 'spellMod', mod: { do: 'noConcentration', spell: 'bless' } }] }];
  const sheet = { spellcasting: { spells }, featuresAndTraits: [{ name: 'Test Focus', description: '', effects }] } as unknown as FifthEditionCharacterData;
  const rows = spellsRows(sheet, spells.map(({ name }) => ({ id: name, name, level: 1, concentration: true }) as unknown as SpellSummary));
  expect(rows.map((row) => [row.spell.name, row.spell.concentration, row.linked!.concentration])).toEqual([['Bless', false, false], ['Haste', true, true]]);
});
