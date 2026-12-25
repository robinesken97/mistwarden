// Added for Mistwarden on 2026-12-25.
/**
 * Spells a feature adds to a class's spell list (a mapping's or a subclass row's `listSpells`): what the pickers are given, the
 * class a chosen spell belongs to, and that it counts as the list's own spells do. SRD names; other classes are invented.
 */

import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import type { SpellSummary } from '@/types/spells';
import { levelUp, type ClassProgression, type LibraryClass, type LibrarySubclass } from '../levelUp';
import { withLibrarySpell } from '../libraryRows';
import { classListSpells } from '../spells';
import { fifthEditionPreparedMax } from '../rules/fifthEdition';
import { mappedEntry, resyncFeatures, type MappingRow } from '../rules/effects/resync';
import { joinedSpells, sheetSpellAbility, spellClass, spellLists, withSpellAbility } from '../rules/spellAbility';

const cls = (name: string, over: Partial<ClassProgression> = {}, source = 'srd'): LibraryClass => ({
  name, source, progression: { hitDie: 8, savingThrows: [], casterKind: 'full', spellcastingAbility: 'wisdom', subclassLevel: 1, levels: Array.from({ length: 20 }, () => ({ features: [] })), ...over },
});
const WARLOCK = cls('Warlock', { casterKind: 'pact', spellcastingAbility: 'charisma' });
const CLERIC = cls('Cleric');
const FIEND: LibrarySubclass = { name: 'The Fiend', source: 'srd', progression: { features: [{ level: 1, name: 'Expanded Spell List' }] } };
const TESTERS: LibrarySubclass = { name: 'Test Domain', source: 'custom:test', progression: { features: [{ level: 1, name: 'Test Spells', listSpells: ['Fireball', 'Fly'] }] } };

const spell = (name: string, level: number, classes: string[]) => ({ id: name.toLowerCase(), name, level, classes, ritual: false, concentration: false, updatedAt: '2026-12-25T00:00:00Z' }) as unknown as SpellSummary;
const LIBRARY = [spell('Bless', 1, ['Cleric']), spell('Fireball', 3, ['Sorcerer', 'Wizard']), spell('Fly', 3, ['Sorcerer', 'Warlock', 'Wizard']), spell('Hex Test', 1, ['Warlock']), spell('Wall of Fire', 4, ['Druid', 'Wizard'])];

const score = (s: number) => ({ score: s, modifier: Math.floor((s - 10) / 2) });
const sheet = (over: Partial<FifthEditionCharacterData> = {}): FifthEditionCharacterData => ({
  characterName: 'Test', class: '', level: 0, classes: [], race: 'Human', proficiencyBonus: 2,
  stats: { strength: score(10), dexterity: score(10), constitution: score(10), intelligence: score(14), wisdom: score(16), charisma: score(16) },
  hp: { maximum: 0, current: 0, temporary: 0 }, ...over,
});
const raised = (from: FifthEditionCharacterData, c: LibraryClass, levels: number, subclass?: LibrarySubclass, mappings: MappingRow[] = []) => {
  let s = from;
  for (let i = 0; i < levels; i++) s = levelUp(s, { cls: c, subclass, hp: 'average', library: [WARLOCK, CLERIC], mappings }).sheet;
  return s;
};
const offered = (s: unknown, name: string, max?: number) => classListSpells(LIBRARY, name, s, max).map((r) => [r.spell.name, r.feature]);

describe('the Fiend\'s expanded spell list (SRD 5.1)', () => {
  const fiend = raised(sheet(), WARLOCK, 5, FIEND);

  it('joins the warlock\'s list, marked with the feature, up to the level asked for', () => {
    expect(offered(fiend, 'Warlock', 3)).toEqual([['Fireball', 'Expanded Spell List'], ['Fly', undefined], ['Hex Test', undefined]]);
    expect(offered(fiend, 'Warlock').map(([n]) => n)).toEqual(['Fireball', 'Fly', 'Hex Test', 'Wall of Fire']);
    expect(joinedSpells(fiend).map((j) => j.name)).toEqual(['Burning Hands', 'Command', 'Blindness/Deafness', 'Scorching Ray', 'Fireball', 'Stinking Cloud', 'Fire Shield', 'Wall of Fire', 'Flame Strike', 'Hallow']);
  });

  it('is no other warlock\'s, and no other class\'s of the character', () => {
    expect(offered(raised(sheet(), WARLOCK, 5), 'Warlock', 3).map(([n]) => n)).toEqual(['Fly', 'Hex Test']);
    expect(offered(raised(fiend, CLERIC, 1), 'Cleric')).toEqual([['Bless', undefined]]);
  });

  it('is read from the table, not copied onto the sheet, and works for a sheet whose feature has no origin', () => {
    expect(fiend.featuresAndTraits?.[0]).not.toHaveProperty('listSpells');
    expect(spellLists({ ...fiend, featuresAndTraits: ['Expanded Spell List'] }, LIBRARY[1])).toEqual(['Sorcerer', 'Wizard', 'Warlock']);
  });

  it('gives a chosen spell the class it joined, by the level-up and by the library picker', () => {
    const learned = levelUp(fiend, { cls: WARLOCK, subclass: FIEND, hp: 'average', spells: [{ name: 'Fireball', level: 3 }] }).sheet;
    expect(learned.spellcasting?.spells?.find((s) => s.name === 'Fireball')).toMatchObject({ class: 'Warlock' });
    expect(withLibrarySpell([], LIBRARY[1], fiend)).toMatchObject([{ name: 'Fireball', class: 'Warlock' }]);
    // A cleric beside the warlock: a row without a class is the warlock's by the joined list.
    expect(spellClass(raised(fiend, CLERIC, 1), { name: 'Fireball' }, LIBRARY[1].classes)).toBe('Warlock');
  });
});

describe('a spell on the list of one casting class and joined to another\'s', () => {
  // Warlock 1 (The Fiend) and wizard 5: Fireball is on the wizard's own list, the feature adds it to the warlock's.
  const WIZARD = cls('Wizard', { spellcastingAbility: 'intelligence' });
  const both = raised(raised(sheet(), WARLOCK, 1, FIEND), WIZARD, 5);
  const fireball = { name: 'Fireball', level: 3 };

  it('is the class\'s whose own list has it, so a row without a class keeps its ability', () => {
    expect(spellClass(both, fireball, LIBRARY[1].classes)).toBe('Wizard');
    expect(withLibrarySpell([], LIBRARY[1], both)).toMatchObject([{ class: 'Wizard' }]);
    expect(sheetSpellAbility(withSpellAbility({ ...both, spellcasting: { ...both.spellcasting, class: 'Warlock', ability: 'Charisma' } }, fireball, LIBRARY[1].classes))).toBe('int');
  });

  it('is the one\'s it joined only where no casting class has it on its own', () => {
    expect(spellClass(both, fireball, ['Sorcerer'])).toBe('Warlock');
    expect(spellClass(both, fireball, ['Warlock', 'Wizard'])).toBeUndefined();
  });
});

describe('a subclass row that names spells', () => {
  it('puts them on the feature as the level-up gives it, and they count toward the number prepared', () => {
    const s = raised(sheet(), CLERIC, 5, TESTERS);
    expect(s.featuresAndTraits?.[0]).toMatchObject({ name: 'Test Spells', listSpells: ['Fireball', 'Fly'] });
    expect(offered(s, 'Cleric', 3)).toEqual([['Bless', undefined], ['Fireball', 'Test Spells'], ['Fly', 'Test Spells']]);
    // Wisdom +3 and 5 levels: 8 prepared, of which Fireball is one.
    const prepared = { ...s, spellcasting: { ...s.spellcasting, spells: withLibrarySpell([], LIBRARY[1], s).map((r) => ({ ...r, prepared: true })) } };
    expect(fifthEditionPreparedMax(prepared).byClass).toEqual([{ name: 'Cleric', max: 8, prepared: 1 }]);
  });
});

describe('a species, a background or a feat that names spells', () => {
  const mapping = (kind: string, owner: string): MappingRow => ({ kind, owner, name: 'test lore', mapping: { listSpells: ['Fireball'] } });
  it.each(['species', 'background', 'feat'] as const)('(%s) adds them to every class the character casts with', (kind) => {
    const entry = mappedEntry({ name: 'Test Lore', description: '' }, { kind, owner: 'Test Owner' }, [mapping(kind, 'test owner')], sheet());
    expect(entry.listSpells).toEqual(['Fireball']);
    const both = { ...raised(raised(sheet(), WARLOCK, 1), CLERIC, 1), featuresAndTraits: [entry] };
    expect(spellLists(both, LIBRARY[1])).toEqual(['Sorcerer', 'Wizard', 'Warlock', 'Cleric']);
    // On both lists the class stays open, as for any spell two classes have.
    expect(withLibrarySpell([], LIBRARY[1], both)[0]).not.toHaveProperty('class');
    expect(spellLists({ ...sheet(), classes: [{ name: 'Fighter', level: 3 }], featuresAndTraits: [entry] }, LIBRARY[1])).toEqual(['Sorcerer', 'Wizard']);
  });

  it('comes onto a sheet by the resync, once', () => {
    const before = { ...raised(sheet(), CLERIC, 1), featuresAndTraits: [{ name: 'Test Lore', description: '', origin: { kind: 'feat', owner: 'Test Owner' } }] };
    const first = resyncFeatures(before, [mapping('feat', 'test owner')], {});
    expect(offered(first.sheet, 'Cleric')).toContainEqual(['Fireball', 'Test Lore']);
    expect(resyncFeatures(first.sheet, [mapping('feat', 'test owner')], {}).changes).toEqual([]);
  });
});
