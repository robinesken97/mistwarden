// Added for Mistwarden on 2027-01-02.
/** What the spell step asks for, warns of and suggests (utils/spellTask.ts, utils/spellSuggestions.ts), on the SRD's classes. */
import { describe, expect, it } from 'vitest';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { openSpells, type SpellGain, type LibrarySpell, type SpellClassRow } from '../rules/classSpells';
import type { MappingRow } from '../rules/effects/resync';
import { SUGGESTED_SPELLS, suggestSpells } from '../spellSuggestions';
import { leftWords, levelTask, spellTask, type Taught } from '../spellTask';
import srd from './fixtures/srdLibrary.json';

const RULES = { classes: srd.classes as unknown as SpellClassRow[], subclasses: [] };
// Every suggested spell on its class's list, and as many others of each level as a class could want.
const LIBRARY: LibrarySpell[] = Object.entries(SUGGESTED_SPELLS).flatMap(([cls, levels]) => Array.from({ length: 10 }, (_, level) => [...(levels[level] ?? []), ...Array.from({ length: 30 }, (_, i) => `${cls} ${level} spell ${i}`)]
  .map((name) => ({ id: `${cls}:${name}`, name: `${name}`, level, classes: [cls], source: 'srd', campaignId: null, school: 'evocation', ritual: false, concentration: false, updatedAt: '1' }))).flat());

type Pick = { name: string; level: number; prepared?: boolean };
const open = (name: string, level: number, spells: Pick[] = [], mappings?: MappingRow[]) => {
  const list = LIBRARY.filter((s) => s.classes![0] === name.toLowerCase());
  const sheet = {
    characterName: 'Test', race: 'Human', proficiencyBonus: 2, classes: [{ name, level, ...(mappings && { subclass: mappings[0].owner }) }], class: name, level,
    featuresAndTraits: (mappings ?? []).map((m) => ({ name: m.name, description: '', origin: { kind: m.kind, owner: m.owner, level: 1 } })),
    stats: Object.fromEntries(['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'].map((a) => [a, { score: 16, modifier: 3 }])), hp: { maximum: 9, current: 9, temporary: 0 },
    spellcasting: { class: name, ability: 'wisdom', cantrips: [], slots: {}, spells: spells.map((s) => ({ prepared: false, ...s, class: name })) },
  } as unknown as FifthEditionCharacterData;
  return openSpells(sheet, list, { ...RULES, mappings }).classes[0];
};
const names = (level: number, n: number, prepared = true): Pick[] => Array.from({ length: n }, (_, i) => ({ name: `cleric ${level} spell ${i}`, level, prepared }));

describe('what the spell step asks for', () => {
  it.each([
    ['Cleric', 3, 'Choose 3 cantrips and prepare 6 spells', 9, [3, 6, 0]],
    ['Bard', 1, 'Choose 2 cantrips and 4 spells', 6, [2, 4, 0]],
    ['Paladin', 2, 'Prepare 4 spells', 4, [0, 4, 0]],
    ['Wizard', 1, 'Choose 3 cantrips and 6 spells for your book, then prepare 4', 13, [3, 6, 4]],
  ])('%s %i: %s', (name, level, title, all, [cantrips, spells, prepare]) => {
    const task = spellTask(open(name, level));
    expect([task.title, task.open, task.left, task.notes]).toEqual([title, all, { cantrips, spells, prepare }, []]);
  });

  it('counts what is chosen, and says nothing once it is enough', () => {
    const task = spellTask(open('Cleric', 3, [...names(0, 3), ...names(1, 6)]));
    expect(task).toMatchObject({ open: 0, notes: [], cantrips: { count: 3, limit: 3 }, counters: [{ word: 'Prepared', count: 6, limit: 6, over: false }] });
  });

  it('warns of too many, each once, with the reason and what to do', () => {
    const { notes, open: left } = spellTask(open('Cleric', 3, [...names(0, 5), ...names(1, 7)]));
    expect(left).toBe(0);
    expect(notes.map((n) => n.id)).toEqual(['cantrips', 'spells']);
    expect(`${notes[1].text} ${notes[1].advice}`).toBe('7 of 6 prepared. A Cleric of level 3 with Wisdom 16 prepares 6. Take one away, or keep it if your DM allows it.');
    expect(notes[0].advice).toBe('Take 2 away, or keep them if your DM allows it.');
  });

  it('warns of a spell of another list', () => {
    const library = [...LIBRARY.filter((s) => s.classes![0] === 'cleric'), { ...LIBRARY[0], id: 'x', name: 'Odd Spell', level: 1, classes: ['Wizard'] }];
    const sheet = { characterName: 'Test', race: 'Human', proficiencyBonus: 2, classes: [{ name: 'Cleric', level: 1 }], class: 'Cleric', level: 1, stats: { wisdom: { score: 16, modifier: 3 } }, hp: { maximum: 9, current: 9, temporary: 0 }, spellcasting: { class: 'Cleric', ability: 'wisdom', cantrips: [], slots: {}, spells: [{ name: 'Odd Spell', level: 1, prepared: true, class: 'Cleric' }] } };
    expect(spellTask(openSpells(sheet, library, RULES).classes[0]).notes.map((n) => n.id)).toEqual(['list:odd spell']);
  });

  it('leaves out of the count what a lesson teaches on top', () => {
    const taught: Taught = { all: new Set(['cleric 0 spell 0']), beside: new Set(['cleric 0 spell 0']) };
    expect(spellTask(open('Cleric', 1, names(0, 4)), taught)).toMatchObject({ cantrips: { count: 3 }, notes: [] });
  });

  // SRD 5.1, Magical Secrets: two of a Bard's 14 spells known at level 10, picked on a card of their own.
  it("leaves room for a lesson's open picks that the number holds already, but warns by the whole number", () => {
    const taught: Taught = { all: new Set(), beside: new Set(), within: 2 };
    const bard = (n: number) => open('Bard', 10, Array.from({ length: n }, (_, i) => ({ name: `bard 1 spell ${i}`, level: 1 })));
    expect(spellTask(bard(0), taught).left).toEqual({ cantrips: 4, spells: 12, prepare: 0 });
    expect(suggestSpells(bard(0), taught)!.add).toHaveLength(16);
    expect(suggestSpells(bard(12), taught)!.add).toHaveLength(4);
    expect(spellTask(bard(14), taught)).toMatchObject({ open: 4, notes: [] });
    expect(spellTask(bard(15), taught).notes.map((n) => n.id)).toEqual(['spells']);
  });

  it("says that a warlock's 6th level spell is the Mystic Arcanum, which Spells Known does not count", () => {
    const warlock = open('Warlock', 11, [{ name: 'True Seeing', level: 6 }]);
    expect(warlock.levels.flatMap((l) => l.spells).find((s) => s.name === 'True Seeing')?.rule).toBe('Mystic Arcanum, once without a slot, back after a long rest');
    expect(spellTask(warlock).counters[0].count).toBe(0);
  });

  it('names everything that is open, for the footer', () => {
    expect(leftWords({ cantrips: 2, spells: 4, prepare: 0 })).toBe('2 cantrips and 4 spells');
    expect(leftWords({ cantrips: 1, spells: 0, prepare: 0 })).toBe('1 cantrip');
    expect(leftWords({ cantrips: 3, spells: 1, prepare: 4 })).toBe('3 cantrips, 1 spell and 4 to prepare');
    expect(leftWords({ cantrips: 0, spells: 0, prepare: 0 })).toBe('');
  });
});

describe('a cantrip a domain gives outright (Light)', () => {
  it('leaves room for the three chosen ones, without a warning', () => {
    const mappings = [{ kind: 'subclass', owner: 'Test Domain', name: 'Test Light', mapping: { learn: { cantrips: ['cleric 0 spell 9'] } } }] as MappingRow[];
    const task = spellTask(open('Cleric', 1, [...names(0, 3), { name: 'cleric 0 spell 9', level: 0 }, ...names(1, 4)], mappings));
    expect(task).toMatchObject({ cantrips: { count: 3, limit: 3 }, open: 0, notes: [] });
  });
});

describe('the suggestion', () => {
  const CASTERS = Object.keys(SUGGESTED_SPELLS).map((c) => c[0].toUpperCase() + c.slice(1));
  it.each(CASTERS.flatMap((name) => [1, 3, 5, 20].map((level) => [name, level] as const)))('fills %s %i exactly, without a warning', (name, level) => {
    const cls = open(name, level);
    if (!cls) return expect(['Paladin', 'Ranger']).toContain(name);
    const { add, prepare } = suggestSpells(cls)!;
    expect(new Set(add.map((s) => s.name)).size).toBe(add.length);
    const after = spellTask(open(name, level, add.map((s) => ({ name: s.name, level: s.level, prepared: cls.way === 'list' || prepare.includes(s.name.toLowerCase()) }))));
    expect([after.open, after.notes]).toEqual([0, []]);
  });

  it('keeps what is chosen and fills only the rest', () => {
    const cls = open('Cleric', 1, [...names(0, 2), ...names(1, 3)]);
    const { add } = suggestSpells(cls)!;
    expect(add.map((s) => s.name)).toEqual(['Sacred Flame', 'Bless']);
  });
});

describe('what a level gained asks for', () => {
  const gain = (over: Partial<SpellGain> = {}): SpellGain => ({ className: 'Cleric', level: 4, way: 'list', cantrips: { count: 1, why: 'Table.' }, learn: { count: 0, why: '' }, swap: { count: 0, why: '' }, prepare: { max: 7, more: 1 }, lines: [], ...over });

  it('names what is new, counts the sheet’s own prepared spells and only the new cantrips', () => {
    const task = levelTask(open('Cleric', 4, names(1, 6)), gain(), []);
    expect(task.title).toBe('Choose 1 cantrip and prepare 1 more spell');
    expect(task.counters).toEqual([{ word: 'Prepared', count: 6, limit: 7, over: false }]);
    expect(task.cantrips).toEqual({ count: 0, limit: 1 });
    expect(task.notes).toEqual([]);
  });

  it('warns of what goes past it, a feature’s own pick not counted', () => {
    const wizard = gain({ className: 'Wizard', way: 'book', cantrips: { count: 0, why: 'None.' }, learn: { count: 2, why: 'Two.' }, prepare: undefined });
    const picked = [1, 2, 3].map((i) => ({ name: `wizard 1 spell ${i}`, level: 1, onTop: i === 3 }));
    const c = open('Wizard', 4, picked);
    expect(levelTask(c, wizard, picked)).toMatchObject({ title: 'Write 2 spells into your book', notes: [], counters: [{ word: 'Book', count: 2, limit: 2 }] });
    expect(levelTask(c, wizard, picked.map(({ onTop: _, ...s }) => s)).notes).toEqual([{ id: 'spells', text: '3 of 2 new spells. Two.', advice: 'Take one away, or keep it if your DM allows it.' }]);
  });

  it('at a level that brings no spell there is nothing to count', () => {
    const task = levelTask(open('Bard', 11), gain({ className: 'Bard', level: 12, way: 'known', cantrips: { count: 0, why: '' }, prepare: undefined }), []);
    expect([task.title, task.counters, task.notes]).toEqual(['Your spells at level 12', [], []]);
  });
});
