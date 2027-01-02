// Added for Mistwarden on 2027-01-02.
/**
 * How each class comes by its spells, what is open to it, and what a level brings (rules/classSpells.ts), against the tables of
 * SRD 5.1, typed here from its text and never worked out by the app. The classes are the SRD's as the seeds make them
 * (fixtures/srdLibrary.json); spells are SRD names with their lists, other classes and books are invented.
 */

import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { addSpells } from '../levelUp';
import { prepareListSpells } from '../sheetSpells';
import {
  classSpells, limitCount, onlyPrepared, openSpells, pickedPrepared, prepareSpell, spellGain, spellNote, unpreparedOfList,
  type LibrarySpell, type OpenSpell, type SpellClassRow, type SpellRules, type SpellSubclassRow,
} from '../rules/classSpells';
import { fifthEditionPreparedMax } from '../rules/fifthEdition';
import type { MappingRow } from '../rules/effects/resync';
import srd from './fixtures/srdLibrary.json';

const CLASSES = srd.classes as unknown as SpellClassRow[];
const RULES: SpellRules = { classes: CLASSES, subclasses: srd.subclasses as unknown as SpellSubclassRow[] };

const score = (s: number) => ({ score: s, modifier: Math.floor((s - 10) / 2) });
type Held = { name: string; level: number; subclass?: string; casting?: object };
/** Every ability 16: +3. */
const sheet = (classes: Held[], over: Record<string, unknown> = {}) => ({
  characterName: 'Test', race: 'Human', proficiencyBonus: 2, classes, class: classes.map((c) => c.name).join(' / '), level: classes.reduce((n, c) => n + c.level, 0),
  stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, score(16)])),
  hp: { maximum: 9, current: 9, temporary: 0 }, ...over,
}) as unknown as FifthEditionCharacterData;
const spell = (name: string, level: number, classes: string[], over: Partial<LibrarySpell> = {}): LibrarySpell => ({
  id: `${over.source ?? 'srd'}:${name}`, name, level, classes, source: 'srd', campaignId: null, school: 'evocation', ritual: false, concentration: false, updatedAt: '2027-01-01T00:00:00.000Z', ...over,
});
const LIBRARY = [
  spell('Light', 0, ['Bard', 'Cleric', 'Sorcerer', 'Wizard']), spell('Sacred Flame', 0, ['Cleric']), spell('Fire Bolt', 0, ['Sorcerer', 'Wizard']),
  spell('Bless', 1, ['Cleric', 'Paladin'], { concentration: true }), spell('Command', 1, ['Cleric', 'Paladin']), spell('Cure Wounds', 1, ['Bard', 'Cleric', 'Druid', 'Paladin', 'Ranger']),
  spell('Detect Magic', 1, ['Bard', 'Cleric', 'Druid', 'Paladin', 'Ranger', 'Sorcerer', 'Wizard'], { ritual: true, concentration: true }),
  spell('Magic Missile', 1, ['Sorcerer', 'Wizard']), spell('Charm Person', 1, ['Bard', 'Druid', 'Sorcerer', 'Warlock', 'Wizard'], { school: 'enchantment' }), spell('Burning Hands', 1, ['Sorcerer', 'Wizard']),
  spell('Aid', 2, ['Cleric', 'Paladin']), spell('Barkskin', 2, ['Druid', 'Ranger']), spell('Spider Climb', 2, ['Sorcerer', 'Warlock', 'Wizard']), spell('Misty Step', 2, ['Sorcerer', 'Warlock', 'Wizard']),
  spell('Fireball', 3, ['Sorcerer', 'Wizard']), spell('Revivify', 3, ['Cleric', 'Paladin']), spell('Call Lightning', 3, ['Druid']), spell('Wish', 9, ['Sorcerer', 'Wizard']),
];
const open = (s: unknown, rules: SpellRules = RULES, library = LIBRARY) => openSpells(s, library, rules);
const all = (o: { cantripSpells: OpenSpell[]; levels: Array<{ spells: OpenSpell[] }> }) => [...o.cantripSpells, ...o.levels.flatMap((l) => l.spells)];
const find = (s: unknown, name: string, at = 0, rules: SpellRules = RULES, library = LIBRARY) => all(open(s, rules, library).classes[at]).find((e) => e.name === name);
const LIFE = { featuresAndTraits: [{ name: 'Domain Spells', description: '', origin: { kind: 'subclass', owner: 'Life Domain', level: 1 } }] };

// ---------------------------------------------------------------------------

describe('how a class comes by its spells, at levels 1, 2, 3, 5, 11, 17 and 20 (SRD 5.1)', () => {
  const LEVELS = [1, 2, 3, 5, 11, 17, 20];
  /** [cantrips, known or prepared with a modifier of +3, highest level]; null before the class casts. */
  type Row = [number | undefined, number, number] | null;
  const FULL = [1, 1, 2, 3, 6, 9, 9];
  const full = (cantrips: number[], of: number[]): Row[] => LEVELS.map((_, i) => [cantrips[i], of[i], FULL[i]]);
  const TABLE: Record<string, { way: string; rows: Row[] }> = {
    Bard: { way: 'known', rows: full([2, 2, 2, 3, 4, 4, 4], [4, 5, 6, 8, 15, 20, 22]) },
    Cleric: { way: 'list', rows: full([3, 3, 3, 4, 5, 5, 5], [4, 5, 6, 8, 14, 20, 23]) },
    Druid: { way: 'list', rows: full([2, 2, 2, 3, 4, 4, 4], [4, 5, 6, 8, 14, 20, 23]) },
    Sorcerer: { way: 'known', rows: full([4, 4, 4, 5, 6, 6, 6], [2, 3, 4, 6, 12, 15, 15]) },
    Wizard: { way: 'book', rows: full([3, 3, 3, 4, 5, 5, 5], [4, 5, 6, 8, 14, 20, 23]) },
    Warlock: { way: 'known', rows: [[2, 2, 1], [2, 3, 1], [2, 4, 2], [3, 6, 3], [4, 11, 5], [4, 14, 5], [4, 15, 5]] },
    Paladin: { way: 'list', rows: [null, [undefined, 4, 1], [undefined, 4, 1], [undefined, 5, 2], [undefined, 8, 3], [undefined, 11, 5], [undefined, 13, 5]] },
    Ranger: { way: 'known', rows: [null, [undefined, 2, 1], [undefined, 3, 1], [undefined, 4, 2], [undefined, 7, 3], [undefined, 10, 5], [undefined, 11, 5]] },
    ...Object.fromEntries(['Barbarian', 'Fighter', 'Monk', 'Rogue'].map((name) => [name, { way: '', rows: LEVELS.map(() => null) }])),
  };

  it('has every class of the SRD in the table', () => expect(Object.keys(TABLE).sort()).toEqual(CLASSES.map((c) => c.name).sort()));

  it.each(Object.entries(TABLE).flatMap(([name, { way, rows }]) => rows.map((row, i) => [name, LEVELS[i], way, row] as const)))('%s %i', (name, level, way, row) => {
    const found = classSpells(sheet([{ name, level }]), RULES);
    if (!row) expect(found).toEqual([]);
    else {
      expect(found).toHaveLength(1);
      expect([found[0].way, found[0].cantrips, found[0].max, found[0].highest]).toEqual([way, ...row]);
      expect(found[0].book).toBe(way === 'book' ? 6 + 2 * (level - 1) : undefined);
    }
  });

  it('gives each class of a multiclass what it has alone, whatever slots they share', () => {
    const both = classSpells(sheet([{ name: 'Cleric', level: 3 }, { name: 'Wizard', level: 5 }]), RULES);
    expect(both.map((c) => [c.name, c.way, c.cantrips, c.max, c.highest])).toEqual([['Cleric', 'list', 3, 6, 2], ['Wizard', 'book', 4, 8, 3]]);
    expect(classSpells(sheet([{ name: 'Paladin', level: 1 }, { name: 'Sorcerer', level: 4 }]), RULES).map((c) => c.name)).toEqual(['Sorcerer']);
  });

  it('reads a class of one\'s own by its row, or by what the sheet keeps of it, with and without a book', () => {
    const levels = Array.from({ length: 20 }, () => ({ features: [] as string[], cantripsKnown: 2 }));
    const tinker = (features: string[] = []): SpellClassRow => ({ name: 'Tinker', progression: { casterKind: 'half-up', spellcastingAbility: 'intelligence', preparedSpells: { level: 'half' }, levels: levels.map((l, i) => (i ? l : { ...l, features })) } });
    const own = sheet([{ name: 'Tinker', level: 5 }]);
    expect(classSpells(own, { classes: [tinker()] })).toMatchObject([{ way: 'list', max: 5, cantrips: 2, highest: 2, ability: 'int' }]);
    expect(classSpells(own, { classes: [tinker(['Spellbook'])] })).toMatchObject([{ way: 'book', max: 5 }]);
    expect(classSpells(own)).toEqual([]);
    expect(classSpells(sheet([{ name: 'Tinker', level: 5, casting: { casterKind: 'half-up', spellcastingAbility: 'intelligence', preparedSpells: { ability: 'intelligence', level: 'half' } } }]))).toMatchObject([{ way: 'list', max: 5, highest: 2 }]);
  });

  it('reads a subclass that casts where its class does not, with its schools', () => {
    const levels = Array.from({ length: 20 }, (_, i) => (i < 2 ? {} : { cantripsKnown: 2, spellsKnown: i < 3 ? 3 : 4 }));
    const knight: SpellSubclassRow = { name: 'Spell Knight', className: 'Fighter', progression: { spellcasting: { casterKind: 'third', spellcastingAbility: 'intelligence', spellSchools: { schools: ['Evocation'], freeAt: [3, 8] }, levels } } };
    const rules = { classes: CLASSES, subclasses: [knight] };
    expect(classSpells(sheet([{ name: 'Fighter', level: 2, subclass: 'Spell Knight' }]), rules)).toEqual([]);
    const at4 = sheet([{ name: 'Fighter', level: 4, subclass: 'Spell Knight' }]);
    expect(classSpells(at4, rules)).toMatchObject([{ name: 'Fighter', level: 4, way: 'known', cantrips: 2, max: 4, highest: 1, ability: 'int', lists: ['Fighter', 'Wizard'], schools: ['Evocation'], anySchool: 1 }]);
    expect(find(at4, 'Magic Missile', 0, rules)?.otherSchool).toBeUndefined();
    expect(find(at4, 'Charm Person', 0, rules)).toMatchObject({ otherSchool: true, state: 'open' });
  });

  it('says nothing in the 2024 edition', () => {
    const s = sheet([{ name: 'Cleric', level: 3 }]);
    expect(classSpells(s, { ...RULES, edition: '2024' })).toEqual([]);
    expect(open(s, { ...RULES, edition: '2024' })).toEqual({ classes: [], others: [] });
    expect(spellGain(s, sheet([{ name: 'Cleric', level: 4 }]), 'Cleric', { ...RULES, edition: '2024' })).toBeNull();
  });
});

describe('the spells open to a class', () => {
  it('are its whole list up to its highest level, by level, cantrips apart, without a row on the sheet', () => {
    const cleric = sheet([{ name: 'Cleric', level: 3 }]);
    const before = JSON.stringify(cleric);
    const [found] = open(cleric).classes;
    expect(found.listed).toBe(true);
    expect(found.cantripSpells.map((s) => s.name)).toEqual(['Light', 'Sacred Flame']);
    expect(found.levels.map((l) => [l.level, l.spells.map((s) => s.name)])).toEqual([[1, ['Bless', 'Command', 'Cure Wounds', 'Detect Magic']], [2, ['Aid']]]);
    expect(find(cleric, 'Bless')).toMatchObject({ state: 'open', castable: false, counts: false, rows: [], sources: [{ kind: 'list', text: 'Cleric spell list' }] });
    expect(JSON.stringify(cleric)).toBe(before);
  });

  it('are none for a paladin at level 1', () => expect(open(sheet([{ name: 'Paladin', level: 1 }])).classes).toEqual([]));

  it('have a domain\'s spells always prepared: on the list with both sources, on no cleric list all the same, and toward no maximum', () => {
    const domain: MappingRow[] = [{ kind: 'subclass', owner: 'test domain', name: 'test spells', mapping: { alwaysSpells: [{ level: 1, spells: ['Bless', 'Burning Hands', 'Not Shown'], spellLevel: 1 }, { level: 5, spells: ['Fireball'] }] } }];
    const s = sheet([{ name: 'Cleric', level: 3, subclass: 'Test Domain' }], { featuresAndTraits: [{ name: 'Test Spells', description: '', origin: { kind: 'subclass', owner: 'Test Domain', level: 1 } }] });
    const rules = { ...RULES, mappings: domain };
    expect(find(s, 'Burning Hands', 0, rules)).toMatchObject({ state: 'always', castable: true, counts: false, rows: [], sources: [{ kind: 'always', text: 'Test Domain: Test Spells' }] });
    expect(find(s, 'Bless', 0, rules)?.sources.map((x) => x.kind)).toEqual(['always', 'list']);
    // One the library does not show stands by its name, at the level its group says.
    expect(find(s, 'Not Shown', 0, rules)).toMatchObject({ level: 1, state: 'always' });
    expect(find(s, 'Not Shown', 0, rules)?.spell).toBeUndefined();
    expect(find(s, 'Fireball', 0, rules)).toBeUndefined();
    const [way] = classSpells(s, rules);
    expect([spellNote(s, way, LIBRARY.find((x) => x.name === 'Burning Hands')!, domain), spellNote(s, way, LIBRARY.find((x) => x.name === 'Fireball')!, domain)?.kind]).toEqual([null, 'not on the list']);
    expect(open(s, rules).classes[0].counts.spells.count).toBe(0);
    expect(() => prepareSpell(s, { name: 'Cleric', way: 'list' }, find(s, 'Burning Hands', 0, rules)!, false, domain)).toThrow('Burning Hands is always prepared.');
    expect(prepareSpell(s, { name: 'Cleric', way: 'list' }, find(s, 'Burning Hands', 0, rules)!, true, domain)).toBe(s);
  });

  it('have the spells of the land a druid chose, by its level, with rows or without', () => {
    const druid = (level: number, over: object = {}) => sheet([{ name: 'Druid', level, subclass: 'Circle of the Land' }], {
      featuresAndTraits: [{ name: 'Circle Spells', description: '', origin: { kind: 'subclass', owner: 'Circle of the Land', level: 3 } }],
      choices: [{ feature: 'subclass:circle of the land:circle spells', option: 'forest', level: 3 }], ...over,
    });
    expect(find(druid(3), 'Spider Climb')).toMatchObject({ state: 'always', counts: false, sources: [{ kind: 'always', text: 'Circle of the Land: Circle Spells' }] });
    expect(find(druid(3), 'Barkskin')?.sources.map((s) => s.kind)).toEqual(['always', 'list']);
    expect(find(druid(3), 'Call Lightning')).toBeUndefined();
    expect(find(druid(5), 'Call Lightning')).toMatchObject({ state: 'always' });
    expect(find(druid(3, { choices: [] }), 'Spider Climb')).toBeUndefined();
    const from = { feature: 'subclass:circle of the land:circle spells', option: 'forest' };
    const rowed = druid(3, { spellcasting: { spells: [{ name: 'Spider Climb', level: 2, prepared: false, alwaysPrepared: true, ritual: false, concentration: false, class: 'Druid', fromChoice: from }] } });
    expect(find(rowed, 'Spider Climb')).toMatchObject({ state: 'always', rows: [0], sources: [{ text: 'Circle of the Land: Circle Spells' }] });
  });

  it('have them on a sheet that names the land beside the subclass, or keeps no list of classes', () => {
    const over = { featuresAndTraits: [{ name: 'Circle Spells (Forest)', description: '', origin: { kind: 'subclass', owner: 'Circle of the Land', level: 3 } }] };
    expect(find(sheet([{ name: 'Druid', level: 3, subclass: 'Circle of the Land (Forest)' }], over), 'Spider Climb')).toMatchObject({ state: 'always' });
    expect(find(sheet([{ name: 'Druid', level: 3 }], { ...over, classes: undefined }), 'Spider Climb')).toMatchObject({ state: 'always' });
  });

  it('have what a subclass adds to the list, which counts as the list\'s own do', () => {
    const fiend = sheet([{ name: 'Warlock', level: 3, subclass: 'The Fiend' }], { featuresAndTraits: [{ name: 'Expanded Spell List', description: '', origin: { kind: 'subclass', owner: 'The Fiend', level: 1 } }] });
    expect(find(fiend, 'Burning Hands')).toMatchObject({ state: 'open', sources: [{ kind: 'added', text: 'Expanded Spell List' }] });
    // Above a warlock's pact slots.
    expect(find(fiend, 'Fireball')).toBeUndefined();
  });

  it('name a species\' spell beside the class\'s own, once, and apart where the class does not have it', () => {
    const tiefling = (name: string) => sheet([{ name, level: 5 }], { race: 'Tiefling', featuresAndTraits: [{ name: 'Infernal Legacy', description: '', origin: { kind: 'species', owner: 'Tiefling' } }] });
    const library = [...LIBRARY, spell('Darkness', 2, ['Druid', 'Sorcerer', 'Warlock', 'Wizard']), spell('Hellish Rebuke', 1, ['Warlock'])];
    const druid = open(tiefling('Druid'), RULES, library);
    expect(all(druid.classes[0]).filter((s) => s.name === 'Darkness')).toMatchObject([{ state: 'open', castable: false, rule: 'once, back after a long rest', sources: [{ kind: 'list' }, { kind: 'given', text: 'Infernal Legacy' }] }]);
    expect(druid.others.map((s) => s.name)).toEqual(['Thaumaturgy', 'Hellish Rebuke']);
    expect(druid.others[1]).toMatchObject({ state: 'given', rule: 'once, back after a long rest' });
  });

  it('are the book\'s and the list\'s for a wizard, and what is known for a sorcerer', () => {
    const row = (name: string, level: number, over = {}) => ({ name, level, prepared: false, ritual: name === 'Detect Magic', concentration: false, ...over });
    const spells = [row('Detect Magic', 1), row('Magic Missile', 1, { prepared: true })];
    const wizard = sheet([{ name: 'Wizard', level: 5 }], { spellcasting: { class: 'Wizard', ability: 'Intelligence', spells, cantrips: ['Fire Bolt'] } });
    expect(['Detect Magic', 'Magic Missile', 'Fireball', 'Fire Bolt'].map((n) => { const s = find(wizard, n)!; return [s.state, s.castable, s.ritual]; }))
      .toEqual([['book', false, true], ['prepared', true, false], ['open', false, false], ['known', true, false]]);
    expect(open(wizard).classes[0].counts).toMatchObject({ cantrips: { count: 1 }, spells: { count: 1 } });
    const sorcerer = sheet([{ name: 'Sorcerer', level: 5 }], { spellcasting: { spells } });
    expect(['Detect Magic', 'Fireball'].map((n) => { const s = find(sorcerer, n)!; return [s.state, s.castable, s.ritual]; })).toEqual([['known', true, false], ['open', false, false]]);
    expect(open(sorcerer).classes[0].counts.spells.count).toBe(2);
  });

  it('are one for each name: the campaign\'s own before the server\'s, a book\'s and the SRD\'s, whose lists stand in where it has none', () => {
    const books = [...LIBRARY, spell('Bless', 1, [], { id: 'book', source: 'custom:test' }), spell('Command', 1, ['Wizard'], { id: 'own', source: 'custom', campaignId: 'c' })];
    const cleric = sheet([{ name: 'Cleric', level: 1 }]);
    expect(all(open(cleric, RULES, books).classes[0]).filter((s) => s.name === 'Bless').map((s) => s.spell?.id)).toEqual(['book']);
    expect(find(cleric, 'Command', 0, RULES, books)).toBeUndefined();
  });

  it('leave out what this reader is not sent, and keep a row the sheet has of it', () => {
    const shown = LIBRARY.filter((s) => s.name !== 'Aid');
    expect(find(sheet([{ name: 'Cleric', level: 3 }]), 'Aid', 0, RULES, shown)).toBeUndefined();
    const held = sheet([{ name: 'Cleric', level: 3 }], { spellcasting: { spells: [{ name: 'Aid', level: 2, prepared: true, ritual: false, concentration: false, class: 'Cleric', librarySpellId: 'srd:Aid' }] } });
    expect(find(held, 'Aid', 0, RULES, shown)).toMatchObject({ state: 'prepared', sources: [{ kind: 'sheet' }] });
    expect(find(held, 'Aid', 0, RULES, shown)?.spell).toBeUndefined();
  });

  it('say that a library has no list for the class, with the sheet\'s rows alone', () => {
    const bare = LIBRARY.map((s) => ({ ...s, classes: [] }));
    const cleric = sheet([{ name: 'Cleric', level: 3 }], { spellcasting: { spells: [{ name: 'Bless', level: 1, prepared: true, ritual: false, concentration: true }] } });
    const [found] = open(cleric, RULES, bare).classes;
    expect(found.listed).toBe(false);
    expect(all(found).map((s) => s.name)).toEqual(['Bless']);
    expect(unpreparedOfList(cleric, { name: 'Aid', level: 2, classes: [] })).toBe(false);
  });

  it('take a few milliseconds for 500 spells', () => {
    const lists = ['Bard', 'Cleric', 'Druid', 'Wizard'];
    const big = () => Array.from({ length: 500 }, (_, i) => spell(`Spell ${i}`, i % 10, lists.filter((_l, k) => (i + k) % 2 === 0 || k === 1)));
    const rows = Array.from({ length: 25 }, (_, i) => ({ name: `Spell ${i * 10 + 1}`, level: 1, prepared: true, ritual: false, concentration: false, class: i % 2 ? 'Cleric' : 'Wizard' }));
    const s = sheet([{ name: 'Cleric', level: 10, subclass: 'Life Domain' }, { name: 'Wizard', level: 10 }], { ...LIFE, spellcasting: { spells: rows } });
    for (let i = 0; i < 20; i++) open(s, RULES, big());
    const times = Array.from({ length: 21 }, () => { const library = big(); const at = performance.now(); open(s, RULES, library); return performance.now() - at; }).sort((a, b) => a - b);
    // The fastest of 21 runs, each with a library not seen before: what the work costs, not what else the machine is doing.
    expect(times[0]).toBeLessThan(15);
  });
});

describe('spells given on top of what the class has', () => {
  const entry = (kind: string, owner: string, name: string) => ({ name, description: '', origin: { kind, owner } });
  const rows = (names: string[], level: number, cls: string, over = {}) => names.map((name) => ({ name, level, prepared: false, ritual: false, concentration: false, class: cls, ...over }));
  const some = (n: number, of = 'Spell') => Array.from({ length: n }, (_, i) => `${of} ${i}`);
  const counts = (s: unknown, rules: SpellRules = RULES) => open(s, rules).classes[0].counts;

  it('raise the number: the land\'s Bonus Cantrip for a druid', () => {
    const druid = (n: number) => sheet([{ name: 'Druid', level: 2, subclass: 'Circle of the Land' }], { featuresAndTraits: [entry('subclass', 'Circle of the Land', 'Bonus Cantrip')], spellcasting: { spells: rows(some(n), 0, 'Druid') } });
    expect(counts(druid(3)).cantrips).toEqual({ kind: 'open', count: 3, limit: 3, why: 'A Druid of level 2 knows 2 cantrips, and Bonus Cantrip gives 1 more.' });
    expect(counts(druid(4)).cantrips.kind).toBe('over');
  });

  it('do so whatever the sheet\'s words: the land beside the subclass, no list of classes, a name of one\'s own, the entry twice', () => {
    const base = { featuresAndTraits: [entry('subclass', 'Circle of the Land', 'Bonus Cantrip')], spellcasting: { spells: rows(some(3), 0, 'Druid') } };
    const druid = (over: object, subclass = 'Circle of the Land') => sheet([{ name: 'Druid', level: 2, subclass }], { ...base, ...over });
    const three = { kind: 'open', count: 3, limit: 3 };
    expect(counts(druid({}, 'Circle of the Land (Forest)')).cantrips).toMatchObject(three);
    expect(counts(druid({ featuresAndTraits: ['Bonus Cantrip'] }, 'Circle of the Land (Forest)')).cantrips).toMatchObject(three);
    for (const featuresAndTraits of [base.featuresAndTraits, ['Bonus Cantrip']]) expect(counts(druid({ classes: undefined, class: 'Druid', featuresAndTraits })).cantrips).toMatchObject(three);
    const atTwo = (name: string) => ({ name, description: '', origin: { kind: 'subclass', owner: 'Circle of the Land', level: 2 } });
    expect(counts(druid({ featuresAndTraits: [atTwo('Natural Recovery'), atTwo('Moss Trick')] })).cantrips).toMatchObject({ ...three, why: 'A Druid of level 2 knows 2 cantrips, and Moss Trick gives 1 more.' });
    // Which one was named anew is not guessed: two of the level are missing, the missing one teaches nothing, or the level is not said.
    const two = { kind: 'over', limit: 2 };
    expect(counts(druid({ featuresAndTraits: [atTwo('Moss Trick')] })).cantrips).toMatchObject(two);
    expect(counts(druid({ featuresAndTraits: [atTwo('Bonus Cantrip'), atTwo('Moss Rest')] })).cantrips).toMatchObject(three);
    expect(counts(druid({ featuresAndTraits: [atTwo('Natural Recovery'), entry('subclass', 'Circle of the Land', 'Moss Trick')] })).cantrips).toMatchObject(two);
    expect(counts(druid({ featuresAndTraits: [...base.featuresAndTraits, ...base.featuresAndTraits] })).cantrips).toMatchObject(three);
    // Another feature of the land, by its own name, is not taken for it.
    expect(counts(druid({ featuresAndTraits: [{ name: 'Natural Recovery', description: '', origin: { kind: 'subclass', owner: 'Circle of the Land', level: 2 } }] })).cantrips).toMatchObject({ kind: 'over', limit: 2 });
  });

  it('count a subclass of one\'s own whose name has brackets, as its mapping is stored', () => {
    const mappings = [
      { kind: 'subclass', owner: 'circle of moss (ua)', name: 'moss cantrip', mapping: { learn: { pick: { count: 1, level: 0 } } } },
      { kind: 'subclass', owner: 'circle of moss (ua)', name: 'moss spells', mapping: { alwaysSpells: [{ level: 2, spells: ['Magic Missile'] }] } },
    ] as MappingRow[];
    const rules = { ...RULES, mappings };
    for (const origin of [{ kind: 'subclass', owner: 'Circle of Moss (UA)', level: 2 }, undefined]) {
      const moss = sheet([{ name: 'Druid', level: 2, subclass: 'Circle of Moss (UA)' }], { featuresAndTraits: ['Moss Cantrip', 'Moss Spells'].map((name) => ({ name, description: '', ...(origin && { origin }) })), spellcasting: { spells: rows(some(3), 0, 'Druid') } });
      expect(counts(moss, rules).cantrips).toMatchObject({ kind: 'open', count: 3, limit: 3 });
      expect(find(moss, 'Magic Missile', 0, rules)).toMatchObject({ state: 'always' });
    }
  });

  it('count each time a feature is taken: a feat with two choices, a feature gained at two levels', () => {
    const mappings = [
      { kind: 'feat', owner: 'test initiate', name: 'test initiate', mapping: { learn: { pick: { count: 1, level: 0 } } } },
      { kind: 'class', owner: 'bard', name: 'test lore', mapping: { learn: { pick: { count: 1, level: 1 } } } },
    ] as MappingRow[];
    const rules = { ...RULES, mappings };
    const bard = (featuresAndTraits: unknown[]) => counts(sheet([{ name: 'Bard', level: 4 }], { featuresAndTraits }), rules);
    const feat = (choice: string) => entry('feat', 'Test Initiate', `Test Initiate (${choice})`);
    const lore = (level: number) => ({ name: 'Test Lore', description: '', origin: { kind: 'class', owner: 'Bard', level } });
    // SRD 5.1, Bard: 3 cantrips and 7 spells known at 4th level.
    expect([bard([feat('Cleric'), feat('Wizard')]).cantrips.limit, bard([feat('Cleric'), feat('Cleric')]).cantrips.limit]).toEqual([5, 4]);
    expect([bard([lore(2), lore(4)]).spells.limit, bard([lore(2), lore(2)]).spells.limit]).toEqual([9, 8]);
  });

  it('are left out by name where a feature gives them outright: a domain\'s Light', () => {
    const mappings = [{ kind: 'subclass', owner: 'test domain', name: 'test light', mapping: { learn: { cantrips: ['Light'] } } }] as MappingRow[];
    const cleric = sheet([{ name: 'Cleric', level: 2, subclass: 'Test Domain' }], { featuresAndTraits: [entry('subclass', 'Test Domain', 'Test Light')], spellcasting: { spells: rows(['Light', ...some(3)], 0, 'Cleric') } });
    expect(counts(cleric, { ...RULES, mappings }).cantrips).toMatchObject({ kind: 'open', count: 3, limit: 3 });
  });

  it('raise it for a species\' cantrip written as a plain name, and not for one that stands apart', () => {
    const elf = (over: object) => sheet([{ name: 'Wizard', level: 1 }], { race: 'High Elf', featuresAndTraits: [entry('species', 'High Elf', 'Cantrip')], spellcasting: over });
    expect(counts(elf({ cantrips: ['Light', 'Fire Bolt', 'Mage Hand', 'Mending'] })).cantrips).toMatchObject({ kind: 'open', count: 4, limit: 4 });
    const apart = { spells: [{ name: 'Mending', level: 0, prepared: false, ritual: false, concentration: false, ability: 'int' }], cantrips: ['Light', 'Fire Bolt', 'Mage Hand'] };
    expect(counts(elf(apart)).cantrips).toMatchObject({ kind: 'open', count: 3, limit: 3 });
  });

  it('raise it for a Lore bard\'s two extra spells, and not for those its table counts already', () => {
    const bard = (n: number, level = 6, name = 'Additional Magical Secrets') => sheet([{ name: 'Bard', level, subclass: 'College of Lore' }], { featuresAndTraits: [name === 'Magical Secrets' ? entry('class', 'Bard', name) : entry('subclass', 'College of Lore', name)], spellcasting: { spells: rows(some(n), 1, 'Bard') } });
    expect(counts(bard(11)).spells).toEqual({ kind: 'open', count: 11, limit: 11, why: 'A Bard of level 6 knows 9 spells, and Additional Magical Secrets gives 2 more.' });
    expect(counts(bard(15, 10, 'Magical Secrets')).spells).toMatchObject({ kind: 'over', limit: 14 });
    // At a level-up the two are no reason to learn fewer.
    expect(spellGain(bard(11), { ...bard(11), classes: [{ name: 'Bard', level: 7, subclass: 'College of Lore' }], level: 7 }, 'Bard', RULES)?.learn.count).toBe(1);
  });

  it('leave a warlock\'s Mystic Arcanum out, with no note, from the level it comes at', () => {
    const library = [...LIBRARY, spell('Circle of Death', 6, ['Sorcerer', 'Warlock', 'Wizard'])];
    const warlock = (level: number, n: number) => sheet([{ name: 'Warlock', level }], { spellcasting: { spells: [...rows(some(n), 1, 'Warlock'), ...rows(['Circle of Death'], 6, 'Warlock')] } });
    const at11 = warlock(11, 11);
    expect(open(at11, RULES, library).classes[0].counts.spells).toMatchObject({ kind: 'open', count: 11, limit: 11 });
    expect(find(at11, 'Circle of Death', 0, RULES, library)).toMatchObject({ state: 'known', counts: false });
    expect(find(at11, 'Circle of Death', 0, RULES, library)?.note).toBeUndefined();
    expect(spellNote(at11, classSpells(at11, RULES)[0], library[library.length - 1])).toBeNull();
    expect(spellNote(at11, classSpells(at11, RULES)[0], { name: 'Test Seven', level: 7, classes: ['Warlock'] })?.kind).toBe('not on the list');
    expect(spellGain(at11, sheet([{ name: 'Warlock', level: 13 }]), 'Warlock', RULES)?.learn).toMatchObject({ count: 1, why: expect.not.stringContaining('the sheet has 12') });
  });
});

describe('preparing', () => {
  const CLERIC = { name: 'Cleric', way: 'list' as const };
  const cleric = sheet([{ name: 'Cleric', level: 3 }]);
  const bless = find(cleric, 'Bless')!;

  it('writes the row of a spell without one, and takes it away again', () => {
    const on = prepareSpell(cleric, CLERIC, bless, true);
    expect(on.spellcasting?.spells).toEqual([{
      name: 'Bless', level: 1, ritual: false, concentration: true, class: 'Cleric', prepared: true, librarySpellId: 'srd:Bless', libraryAppliedId: 'srd:Bless', librarySyncedAt: '2027-01-01T00:00:00.000Z',
      fromPreparing: { name: 'Bless', level: 1, ritual: false, concentration: true, class: 'Cleric' },
    }]);
    expect(prepareSpell(on, CLERIC, bless, true)).toBe(on);
    expect(find(on, 'Bless')).toMatchObject({ state: 'prepared', castable: true, counts: true, rows: [0], sources: [{ kind: 'list' }] });
    const off = prepareSpell(on, CLERIC, bless, false);
    expect(off.spellcasting?.spells).toEqual([]);
    expect(prepareSpell(off, CLERIC, bless, false)).toBe(off);
  });

  it('only unmarks a row somebody changed, and one that was there before', () => {
    const on = prepareSpell(cleric, CLERIC, bless, true);
    const changed = (over: object) => ({ ...on, spellcasting: { ...on.spellcasting, spells: on.spellcasting!.spells!.map((s) => ({ ...s, ...over })) } }) as FifthEditionCharacterData;
    for (const over of [{ description: 'Mine.' }, { concentration: false }, { ability: 'cha' }]) {
      const s = changed(over);
      expect(onlyPrepared(s.spellcasting!.spells![0])).toBe(false);
      expect(prepareSpell(s, CLERIC, bless, false).spellcasting?.spells).toMatchObject([{ ...over, prepared: false }]);
    }
    const old = sheet([{ name: 'Cleric', level: 3 }], { spellcasting: { spells: [{ name: 'Bless', level: 1, prepared: false, ritual: false, concentration: true }] } });
    const twice = prepareSpell(prepareSpell(old, CLERIC, bless, true), CLERIC, bless, false);
    expect(twice).toEqual(old);
  });

  it('shows a sheet made before once, whatever rows it has of a spell, and loses none', () => {
    const rows = [{ name: 'Bless', level: 1, prepared: false, ritual: false, concentration: true }, { name: 'bless', level: 1, prepared: true, ritual: false, concentration: true, librarySpellId: 'srd:Bless' }, { name: 'My Own', level: 1, prepared: false, ritual: false, concentration: false }, { name: 'Revivify', level: 3, prepared: false, ritual: false, concentration: false }];
    const old = sheet([{ name: 'Cleric', level: 3 }], { spellcasting: { spells: rows } });
    const [found] = open(old).classes;
    expect(all(found).filter((s) => s.name.toLowerCase() === 'bless')).toMatchObject([{ state: 'prepared', rows: [1, 0] }]);
    expect(all(found).filter((s) => s.sources[0].kind === 'sheet').map((s) => s.name)).toEqual(['My Own', 'Revivify']);
    expect(prepareSpell(old, CLERIC, find(old, 'Bless')!, false).spellcasting?.spells).toHaveLength(4);
  });

  it('is each class\'s own: a spell on both lists is prepared for the one asked, with its maximum', () => {
    const both = sheet([{ name: 'Cleric', level: 3 }, { name: 'Wizard', level: 3 }]);
    const on = prepareSpell(both, CLERIC, find(both, 'Detect Magic')!, true);
    const [forCleric, forWizard] = open(on).classes;
    expect([all(forCleric), all(forWizard)].map((l) => l.find((s) => s.name === 'Detect Magic')?.state)).toEqual(['prepared', 'open']);
    expect([forCleric, forWizard].map((c) => [c.counts.spells.count, c.max])).toEqual([[1, 6], [0, 6]]);
    expect(fifthEditionPreparedMax(on).byClass).toEqual([{ name: 'Cleric', max: 6, prepared: 1 }, { name: 'Wizard', max: 6, prepared: 0 }]);
    // Not in the book yet: written into it, and nothing is refused.
    expect(find(prepareSpell(on, { name: 'Wizard', way: 'book' }, find(on, 'Detect Magic', 1)!, true), 'Detect Magic', 1)).toMatchObject({ state: 'prepared' });
  });

  it('goes by the rows the list was shown with: one linked under a name of its own', () => {
    const library = [...LIBRARY, spell('Bless', 1, ['Cleric'], { id: 'own', source: 'custom', campaignId: 'c' })];
    const dawn = (prepared: boolean) => sheet([{ name: 'Cleric', level: 3 }], { spellcasting: { spells: [{ name: 'My Own', level: 1, prepared: false, ritual: false, concentration: false }, { name: 'Bless of Dawn', level: 1, prepared, ritual: false, concentration: true, class: 'Cleric', librarySpellId: 'srd:Bless' }] } });
    const off = prepareSpell(dawn(true), CLERIC, find(dawn(true), 'Bless', 0, RULES, library)!, false);
    expect(off.spellcasting?.spells).toMatchObject([{ name: 'My Own' }, { name: 'Bless of Dawn', prepared: false }]);
    const on = prepareSpell(dawn(false), CLERIC, find(dawn(false), 'Bless', 0, RULES, library)!, true);
    expect(on.spellcasting?.spells).toMatchObject([{ name: 'My Own', prepared: false }, { name: 'Bless of Dawn', prepared: true }]);
    // The sheet changed meanwhile: the row is looked for again, and never another one taken in its place.
    const moved = dawn(true);
    moved.spellcasting!.spells = moved.spellcasting!.spells!.slice(1);
    expect(prepareSpell(moved, CLERIC, find(dawn(true), 'Bless', 0, RULES, library)!, false).spellcasting?.spells).toMatchObject([{ name: 'Bless of Dawn', prepared: false }]);
  });

  it('goes by the name for a row whose link is dead, and adds no second one', () => {
    const dead = (prepared: boolean) => sheet([{ name: 'Cleric', level: 3 }], { spellcasting: { spells: [{ name: 'Bless', level: 1, prepared, ritual: false, concentration: true, class: 'Cleric', librarySpellId: 'gone' }] } });
    const shown = find(cleric, 'Bless')!;
    // Shown before the row came, and asked for by the library's row alone.
    for (const target of [shown, { name: 'Bless', level: 1, spell: shown.spell }]) {
      expect(prepareSpell(dead(false), CLERIC, target, true).spellcasting?.spells).toMatchObject([{ name: 'Bless', prepared: true, librarySpellId: 'gone' }]);
      expect(prepareSpell(dead(true), CLERIC, target, false).spellcasting?.spells).toMatchObject([{ prepared: false }]);
    }
    // One that is linked to another spell is that one's, though it has the name.
    const other = sheet([{ name: 'Cleric', level: 3 }], { spellcasting: { spells: [{ name: 'Bless', level: 1, prepared: true, ritual: false, concentration: false, class: 'Cleric', librarySpellId: 'srd:Command' }] } });
    expect(prepareSpell(other, CLERIC, find(other, 'Bless')!, false)).toBe(other);
  });

  it('goes by them for a row without a class, where a book\'s row without class lists stands first', () => {
    const library = [...LIBRARY, spell('Bless', 1, [], { id: 'book', source: 'custom:test' })];
    const both = (prepared: boolean) => sheet([{ name: 'Wizard', level: 3 }, { name: 'Cleric', level: 3 }], { spellcasting: { class: 'Wizard', ability: 'Intelligence', spells: [{ name: 'Bless', level: 1, prepared, ritual: false, concentration: true }] } });
    expect(find(both(true), 'Bless', 1, RULES, library)).toMatchObject({ state: 'prepared', rows: [0] });
    expect(prepareSpell(both(true), CLERIC, find(both(true), 'Bless', 1, RULES, library)!, false).spellcasting?.spells).toMatchObject([{ prepared: false }]);
    expect(prepareSpell(both(false), CLERIC, find(both(false), 'Bless', 1, RULES, library)!, true).spellcasting?.spells).toMatchObject([{ prepared: true }]);
  });

  it('goes over the maximum, and says so', () => {
    const one = sheet([{ name: 'Cleric', level: 1 }], { stats: { wisdom: score(10) } });
    const names = ['Bless', 'Command'].map((name) => ({ target: find(one, name)!, on: true }));
    const [found] = open(prepareListSpells(one, CLERIC, names)).classes;
    expect(found).toMatchObject({ max: 1, counts: { spells: { kind: 'over', count: 2, limit: 1, why: 'A Cleric of level 1 with Wisdom 10 prepares 1.' } } });
    expect(open(sheet([{ name: 'Cleric', level: 3 }])).classes[0].counts).toEqual({ cantrips: { kind: 'open', count: 0, limit: 3, why: 'A Cleric of level 3 knows 3 cantrips.' }, spells: { kind: 'open', count: 0, limit: 6, why: 'A Cleric of level 3 with Wisdom 16 prepares 6.' } });
    expect(open({ ...one, preparedMaxMode: 'manual', preparedMax: 7 }).classes[0]).toMatchObject({ max: 7, counts: { spells: { limit: 7, why: 'The maximum typed on the sheet is 7.' } } });
  });

  it('is refused for a cantrip and for a class that knows its spells', () => {
    expect(() => prepareSpell(cleric, CLERIC, find(cleric, 'Light')!, true)).toThrow('A cantrip is never prepared.');
    expect(() => prepareSpell(cleric, { name: 'Bard', way: 'known' }, bless, true)).toThrow('knows its spells');
  });

  it('keeps the ability of a class the SRD does not name on the row, as the level-up does', () => {
    const on = prepareSpell(sheet([{ name: 'Tinker', level: 3 }]), { name: 'Tinker', way: 'list', ability: 'int' }, bless, true);
    expect(on.spellcasting?.spells?.[0]).toMatchObject({ class: 'Tinker', ability: 'int' });
    expect(onlyPrepared(on.spellcasting!.spells![0])).toBe(true);
  });
});

describe('a spell that is not open to the class', () => {
  const cleric = sheet([{ name: 'Cleric', level: 3 }]);
  const note = (name: string, s: unknown = cleric) => spellNote(s, classSpells(s, RULES)[0], LIBRARY.find((x) => x.name === name)!);

  it('can be taken, and is said with its reason', () => {
    expect(note('Fireball')).toEqual({ kind: 'not on the list', why: 'Fireball is not on the Cleric spell list.' });
    expect(note('Revivify')).toEqual({ kind: 'not on the list', why: 'Revivify is of 3rd level. A Cleric of level 3 prepares spells up to 2nd level.' });
    expect(note('Bless')).toBeNull();
    expect(spellNote(cleric, classSpells(cleric)[0], { name: 'My Own', level: 1, classes: [] })).toBeNull();
    const taken = prepareSpell(cleric, { name: 'Cleric', way: 'list' }, { name: 'Fireball', level: 3, spell: LIBRARY.find((x) => x.name === 'Fireball') }, true);
    expect(find(taken, 'Fireball')).toMatchObject({ state: 'prepared', counts: true, note: { kind: 'not on the list', why: 'Fireball is not on the Cleric spell list.' } });
    expect(find(taken, 'Bless')?.note).toBeUndefined();
  });

  it('is not one a feature adds or keeps prepared', () => {
    const fiend = sheet([{ name: 'Warlock', level: 5, subclass: 'The Fiend' }], { featuresAndTraits: [{ name: 'Expanded Spell List', description: '', origin: { kind: 'subclass', owner: 'The Fiend', level: 1 } }] });
    expect([note('Fireball', fiend), note('Magic Missile', fiend)?.kind]).toEqual([null, 'not on the list']);
  });
});

describe('the picks of a new character that start prepared', () => {
  const picks = ['Bless', 'Command', 'Cure Wounds', 'Detect Magic', 'Aid'].map((name) => ({ name, level: 1 }));
  const of = (s: unknown) => pickedPrepared(s, classSpells(s, RULES)[0], [{ name: 'Light', level: 0 }, ...picks]);
  it('are all of them for a class that prepares from its list, over the maximum too, with the reason', () => {
    expect(of(sheet([{ name: 'Cleric', level: 1 }]))).toEqual({ prepared: picks.map((p) => p.name), count: { kind: 'over', count: 5, limit: 4, why: 'A Cleric of level 1 with Wisdom 16 prepares 4.' } });
    // What the domain keeps prepared is none of them.
    expect(of(sheet([{ name: 'Cleric', level: 1, subclass: 'Life Domain' }], LIFE))).toMatchObject({ prepared: ['Command', 'Detect Magic', 'Aid'], count: { kind: 'open', count: 3 } });
  });
  it('are none of a full book, whose choice is the player\'s, and none for a class that knows its spells', () => {
    expect(of(sheet([{ name: 'Wizard', level: 1 }])).prepared).toEqual([]);
    expect(of(sheet([{ name: 'Wizard', level: 2 }])).prepared).toHaveLength(5);
    expect(of(sheet([{ name: 'Bard', level: 1 }])).prepared).toEqual([]);
  });
});

describe('a cast of a spell the sheet has no row for', () => {
  const bless = { name: 'Bless', level: 1, classes: ['Cleric', 'Paladin'] };
  it('needs it prepared where it is on the list of a class that prepares', () => {
    expect(unpreparedOfList(sheet([{ name: 'Cleric', level: 3 }]), bless)).toBe(true);
    expect(unpreparedOfList(sheet([{ name: 'Cleric', level: 3 }]), { ...bless, level: 0 })).toBe(false);
    expect(unpreparedOfList(sheet([{ name: 'Cleric', level: 3 }]), bless, { edition: '2024' })).toBe(false);
    expect(unpreparedOfList(sheet([{ name: 'Sorcerer', level: 3 }]), bless)).toBe(false);
    expect(unpreparedOfList(sheet([{ name: 'Paladin', level: 1 }]), bless)).toBe(false);
  });
  it('does not where a feature keeps it always prepared', () => {
    expect(unpreparedOfList(sheet([{ name: 'Cleric', level: 3, subclass: 'Life Domain' }], LIFE), bless)).toBe(false);
  });
});

describe('what a level brings', () => {
  const gain = (name: string, to: number, over: Record<string, unknown> = {}, rules: SpellRules = RULES) => spellGain(sheet([{ name, level: to - 1 }], over), sheet([{ name, level: to }], over), name, rules)!;
  const known = (n: number) => ({ spellcasting: { spells: Array.from({ length: n }, (_, i) => ({ name: `Known ${i}`, level: 1, prepared: false, ritual: false, concentration: false })) } });

  it('is one more to prepare and a level of spells for a class that prepares from its list, and nothing to learn', () => {
    expect(gain('Cleric', 3)).toMatchObject({ way: 'list', learn: { count: 0 }, swap: { count: 0 }, prepare: { max: 6, more: 1 }, opens: 2 });
    expect(gain('Cleric', 3).lines).toEqual(['All 2nd-level spells of the Cleric spell list are open now.', 'You can prepare 1 more: 6 spells in all.', 'Learn 3 cantrips.']);
    expect(gain('Cleric', 4).opens).toBeUndefined();
    expect(limitCount(gain('Druid', 2).learn, 1)).toEqual({ kind: 'over', count: 1, limit: 0, why: 'A Druid prepares from the whole Druid spell list and learns no single spells.' });
    expect(gain('Paladin', 2)).toMatchObject({ prepare: { max: 4, more: 4 }, opens: 1, cantrips: { count: 0 } });
    expect(spellGain(sheet([{ name: 'Fighter', level: 1 }]), sheet([{ name: 'Fighter', level: 2 }]), 'Fighter', RULES)).toBeNull();
  });

  it('is two spells into a wizard\'s book, six into a new one', () => {
    expect(gain('Wizard', 5).learn).toEqual({ count: 2, why: 'A level adds two spells to the spellbook.' });
    expect(spellGain(sheet([{ name: 'Fighter', level: 1 }]), sheet([{ name: 'Fighter', level: 1 }, { name: 'Wizard', level: 1 }]), 'Wizard', RULES)?.learn.count).toBe(6);
  });

  it('is the table\'s number for those that know theirs, with one to change, and a reason past it', () => {
    const bard = gain('Bard', 5, known(7));
    expect(bard).toMatchObject({ way: 'known', learn: { count: 1 }, swap: { count: 1 }, opens: 3 });
    expect(bard.prepare).toBeUndefined();
    expect(limitCount(bard.learn, 1).kind).toBe('open');
    expect(limitCount(bard.learn, 2)).toEqual({ kind: 'over', count: 2, limit: 1, why: 'A Bard of level 5 knows 8 spells, 1 more than before: 1 to learn now.' });
    // Fewer on the sheet than the table says: what is missing may be caught up; more, and the level still gives its own.
    expect(gain('Bard', 5, known(5)).learn.count).toBe(3);
    expect(gain('Bard', 5, known(12)).learn.count).toBe(1);
    // SRD 5.1, Sorcerer: 12 spells known at 11th and 12th level.
    expect(gain('Sorcerer', 12, known(12)).learn.count).toBe(0);
    expect(gain('Ranger', 2)).toMatchObject({ learn: { count: 2 }, swap: { count: 0 }, opens: 1 });
  });

  it('says nothing of a number where no table says a number', () => {
    const { learn, cantrips } = gain('Bard', 5, {}, {});
    expect([limitCount(learn, 99), limitCount(cantrips, 99)]).toMatchObject([{ kind: 'open', limit: null }, { kind: 'open', limit: null }]);
  });
});

it('a row the level-up or the builder wrote is never taken for one of preparing', () => {
  const rows = addSpells(undefined, [{ name: 'Bless', level: 1 }], 'Cleric').spells!;
  expect(onlyPrepared(rows[0])).toBe(false);
});
