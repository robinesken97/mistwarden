// Added for Mistwarden on 2026-12-25.
/**
 * Building blocks for a book's features, as an instance maps them: spells that join a list by class level, uses equal to the
 * proficiency bonus, and a die that grows with the total level. Every name but the classes is invented.
 */

import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { FeatureEntry } from '../featureEntries';
import { levelUp, type ClassProgression, type LibraryClass, type LibrarySubclass } from '../levelUp';
import { dieActionSides, readLevelFormula, levelFormulaValue } from '../rules/fifthEdition';
import { mappedEntry, type MappingRow } from '../rules/effects/resync';
import { joinedSpells } from '../rules/spellAbility';

const cls = (name: string, over: Partial<ClassProgression> = {}): LibraryClass => ({
  name, source: 'srd', progression: { hitDie: 8, savingThrows: [], casterKind: 'full', spellcastingAbility: 'wisdom', subclassLevel: 1, levels: Array.from({ length: 20 }, () => ({ features: [] })), ...over },
});
const CLERIC = cls('Cleric');
const LANTERNS: LibrarySubclass = { name: 'Lantern Domain', source: 'custom:test', progression: { features: [{ level: 1, name: 'Lantern Lore' }] } };
const score = (s: number) => ({ score: s, modifier: Math.floor((s - 10) / 2) });
const sheet = (over: Partial<FifthEditionCharacterData> = {}): FifthEditionCharacterData => ({
  characterName: 'Test', class: '', level: 0, classes: [], race: 'Human', proficiencyBonus: 2,
  stats: { strength: score(10), dexterity: score(10), constitution: score(10), intelligence: score(10), wisdom: score(16), charisma: score(10) },
  hp: { maximum: 0, current: 0, temporary: 0 }, ...over,
});
const row = (mapping: MappingRow['mapping']): MappingRow => ({ kind: 'subclass', owner: 'lantern domain', name: 'lantern lore', mapping });
const raised = (from: FifthEditionCharacterData, levels: number, mappings: MappingRow[]) => {
  let s = from;
  for (let i = 0; i < levels; i++) s = levelUp(s, { cls: CLERIC, subclass: LANTERNS, hp: 'average', library: [CLERIC], mappings }).sheet;
  return s;
};

describe('spells a feature brings by class level', () => {
  const joins = [row({ listSpells: ['Light', { level: 3, spells: ['Fireball'] }, { level: 5, spells: ['Fly'] }] })];
  const names = (s: unknown) => joinedSpells(s).map((j) => j.name);

  it('join the class\'s list at the level each group names', () => {
    expect(names(raised(sheet(), 1, joins))).toEqual(['Light']);
    expect(names(raised(sheet(), 3, joins))).toEqual(['Light', 'Fireball']);
    expect(names(raised(sheet(), 5, joins))).toEqual(['Light', 'Fireball', 'Fly']);
  });

  it('count the level in the feature\'s own class, not the total', () => {
    const s = raised(sheet(), 1, joins);
    expect(names({ ...s, level: 7, classes: [...s.classes!, { name: 'Wizard', level: 6 }] })).toEqual(['Light']);
  });

  it('are always prepared where the mapping says so, group by group', () => {
    const always = [row({ alwaysSpells: [{ level: 1, spells: ['Light Ward'] }, { level: 3, spells: ['Lamp Step'] }] })];
    const prepared = (s: FifthEditionCharacterData) => (s.spellcasting?.spells ?? []).filter((x) => x.alwaysPrepared).map((x) => x.name);
    expect(prepared(raised(sheet(), 2, always))).toEqual(['Light Ward']);
    expect(prepared(raised(sheet(), 3, always))).toEqual(['Light Ward', 'Lamp Step']);
  });

  it('skip a group that does not read, and keep the others', () => {
    const entry = { name: 'Lantern Lore', origin: { kind: 'subclass', owner: 'Lantern Domain' }, listSpells: ['Light', { level: 'x', spells: ['No'] }, { level: 1 }, 7, { level: 1, spells: ['Fly', 3] }] };
    expect(names({ ...raised(sheet(), 1, []), featuresAndTraits: [entry] })).toEqual(['Light', 'Fly']);
  });
});

describe('uses equal to the proficiency bonus', () => {
  const uses = [row({ uses: { max: { proficiency: true }, recharge: 'long' } })];
  const usesOf = (s: FifthEditionCharacterData) => (s.featuresAndTraits?.[0] as { uses?: unknown }).uses;

  it('follow the bonus as the character levels up, spent ones kept', () => {
    const four = raised(sheet(), 4, uses);
    expect(usesOf(four)).toEqual({ max: 2, used: 0, recharge: 'long' });
    const [first, ...rest] = four.featuresAndTraits as FeatureEntry[];
    const spent = { ...four, featuresAndTraits: [{ ...first, uses: { max: 2, used: 1, recharge: 'long' as const } }, ...rest] };
    expect(usesOf(raised(spent, 1, uses))).toEqual({ max: 3, used: 1, recharge: 'long' });
  });

  it('stay as they are where they were set by hand', () => {
    const four = raised(sheet(), 4, uses);
    const [first, ...rest] = four.featuresAndTraits as FeatureEntry[];
    const byHand = { ...four, featuresAndTraits: [{ ...first, uses: { max: 7, used: 0, recharge: 'long' as const }, blocksMode: { uses: 'manual' as const } }, ...rest] };
    expect(usesOf(raised(byHand, 1, uses))).toEqual({ max: 7, used: 0, recharge: 'long' });
  });
});

describe('a die that grows with the total level', () => {
  const die = { class: '*', steps: [{ level: 1, value: 6 }, { level: 5, value: 8 }, { level: 11, value: 10 }] };
  it('reads every class together, where the class is "*"', () => {
    const at = (levels: Array<[string, number]>) => levelFormulaValue(readLevelFormula(die)!, { classes: levels.map(([name, level]) => ({ name, level })) });
    expect([at([['Fighter', 4]]), at([['Fighter', 3], ['Wizard', 2]]), at([['Rogue', 11]])]).toEqual([6, 8, 10]);
  });

  it('is the die of a species\' feature', () => {
    const entry = mappedEntry({ name: 'Ember Spark', description: '' }, { kind: 'species', owner: 'Emberkin' },
      [{ kind: 'species', owner: 'emberkin', name: 'ember spark', mapping: { die: { do: 'add', on: ['check'], whose: 'own', die } } }], sheet());
    expect(dieActionSides(entry.die!, { classes: [{ name: 'Fighter', level: 3 }, { name: 'Wizard', level: 2 }] })).toBe(8);
  });
});
