// Added for Mistwarden on 2027-01-02.
/** "What changes" against the sheet that is saved: every value and name the page says stands there, and nothing else went or came. */
import { describe, expect, it } from 'vitest';
import { SRD_BACKGROUNDS, SRD_CLASSES, SRD_SPECIES, SRD_SUBCLASSES } from '@/test/srdOrigins';
import type { BackgroundRow, SpeciesRow } from '@/types/characterOptions';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { buildCharacter, emptyBuilderState, previewBuild, type BuilderState } from '../characterBuilder';
import { levelUp, type LibraryClass, type LibrarySubclass } from '../levelUp';
import { planChange, withHitDieRolls, type ChangedRow, type ChangeLibrary, type OriginChange } from '../originChange';
import { readProficiencyGroups } from '../proficiencies';
import { FIFTH_EDITION_SKILLS } from '../rules/fifthEdition';
import { settleDerivedStats } from '../sheetMechanics';
import srdLibrary from './fixtures/srdLibrary.json';

type Sheet = FifthEditionCharacterData;
const SPELLS = [
  ...['Fire Bolt', 'Light', 'Mage Hand', 'Prestidigitation'].map((name) => ({ name, level: 0, classes: ['Wizard', 'Sorcerer'] })),
  ...['Magic Missile', 'Shield', 'Sleep'].map((name) => ({ name, level: 1, classes: ['Wizard', 'Sorcerer'] })),
  ...['Bless', 'Cure Wounds'].map((name) => ({ name, level: 1, classes: ['Cleric'] })), { name: 'Sacred Flame', level: 0, classes: ['Cleric'] },
];
const rowsOf = <T,>(list: readonly unknown[]) => (list as Array<{ name: string }>).map((r) => ({ ...r, id: r.name.toLowerCase(), source: 'srd' })) as unknown as T[];
const LIBRARIES: Record<string, ChangeLibrary> = {
  'the test rows': { species: SRD_SPECIES, backgrounds: SRD_BACKGROUNDS, classes: SRD_CLASSES, subclasses: SRD_SUBCLASSES, feats: [], mappings: [], spells: SPELLS },
  // As the server's importer stores the SRD.
  'the imported SRD': {
    species: rowsOf<SpeciesRow>(srdLibrary.species), backgrounds: [...rowsOf<BackgroundRow>(srdLibrary.backgrounds), SRD_BACKGROUNDS[1]], classes: rowsOf<LibraryClass>(srdLibrary.classes),
    subclasses: rowsOf<LibrarySubclass>(srdLibrary.subclasses), feats: [], mappings: [], spells: SPELLS,
  },
};
const ABILITIES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] as const;
const STARTER = {
  characterName: 'New Character', class: 'Fighter', level: 1, race: 'Human', proficiencyBonus: 2, acMode: 'computed', speedMode: 'computed', armorClass: 10, speed: 30, baseSpeed: 30,
  stats: Object.fromEntries(ABILITIES.map((a) => [a, { score: 10, modifier: 0 }])), hp: { maximum: 10, current: 10, temporary: 0 }, hitDice: [],
  currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, inventory: [], featuresAndTraits: [], proficienciesAndLanguages: [], spellcasting: { class: '', ability: '', cantrips: [], spells: [], slots: Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => [n, { total: 0, expended: 0 }])) },
} as unknown as Sheet;

function character(library: ChangeLibrary, className: string, over: Partial<BuilderState> = {}): Sheet {
  const cls = library.classes.find((c) => c.name === className)!;
  const subclass = library.subclasses!.find((s) => s.className === className)!;
  const due = 4 >= cls.progression.subclassLevel;
  const state: BuilderState = {
    ...emptyBuilderState(), name: 'Mara', species: { name: 'Elf', id: 'elf', subspecies: 'High Elf' }, background: { name: 'Acolyte', id: 'acolyte' }, languages: ['Draconic', 'Dwarvish', 'Giant'],
    cls: { name: className, level: 4, hitDie: cls.progression.hitDie, ...(due && { subclass: subclass.name }) }, classSkills: className === 'Fighter' ? ['Athletics', 'Survival'] : ['History', 'Medicine'],
    improvements: { 4: { mode: 'one', abilities: ['constitution'], feat: null } }, ...over,
  };
  const context = {
    species: library.species.find((s) => s.name === state.species?.name), background: library.backgrounds.find((b) => b.name === state.background?.name), cls, ...(due && { subclass }), library: [...library.classes], feats: [], mappings: [], spellLibrary: SPELLS,
  };
  const grantPicks = Object.fromEntries(previewBuild(state, context).offers.map((o) => [o.id, (o.from ?? ['Own tools']).slice(0, o.count)]));
  const four = buildCharacter(STARTER, { ...state, grantPicks }, context);
  // One level on record, its hit die rolled.
  return settleDerivedStats(levelUp(four, { cls, hp: { roll: 3 }, library: [...library.classes], subclasses: [...library.subclasses!], spellLibrary: SPELLS, at: new Date('2027-01-02T10:00:00Z') }).sheet);
}

const feature = (f: string | { name: string }) => (typeof f === 'string' ? f : f.name);
const boxes = (sheet: Sheet, box: 'armor' | 'weapons' | 'tools' | 'languages') => readProficiencyGroups(sheet)[box].split(',').map((n) => n.trim().replace(/^and /i, '')).filter(Boolean);
/** What a sheet holds of each kind the page tells of: read from the sheet alone, not by the plan's own readers. */
const NAMES: Partial<Record<ChangedRow['what'], (sheet: Sheet) => string[]>> = {
  feature: (s) => s.featuresAndTraits!.map(feature),
  skill: (s) => FIFTH_EDITION_SKILLS.filter((k) => (s.skills as unknown as Record<string, { proficient?: boolean }>)?.[k.key]?.proficient).map((k) => k.label),
  save: (s) => ABILITIES.filter((a) => s.savingThrows?.[a]?.proficient).map((a) => a[0].toUpperCase() + a.slice(1)),
  armor: (s) => boxes(s, 'armor'), weapons: (s) => boxes(s, 'weapons'), tools: (s) => boxes(s, 'tools'), languages: (s) => boxes(s, 'languages'),
  spell: (s) => [...s.spellcasting?.cantrips ?? [], ...(s.spellcasting?.spells ?? []).map((x) => x.name)],
  item: (s) => s.inventory!.map((i) => i.name),
};
const SLOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
const FIGURES = (s: Sheet): Record<string, number> => ({
  ...Object.fromEntries(ABILITIES.map((a) => [`score ${a[0].toUpperCase()}${a.slice(1)}`, s.stats[a].score])), 'hitPoints Hit point maximum': s.hp!.maximum, 'speed Speed': s.speed!, 'armorClass Armor Class': s.armorClass!,
  'darkvision Darkvision': s.darkvisionFeet ?? 0, ...Object.fromEntries(SLOTS.map((n) => [`slots Level ${n}`, s.spellcasting?.slots?.[n]?.total ?? 0])),
});
const less = (a: readonly string[], b: readonly string[]) => { const left = [...b]; return a.filter((n) => { const at = left.indexOf(n); if (at >= 0) left.splice(at, 1); return at < 0; }).sort(); };

const WIZARD: OriginChange = { what: 'class', state: { cls: { name: 'Wizard', level: 5, hitDie: 6, subclass: 'School of Evocation' }, classSkills: ['Arcana', 'History'], spells: [{ name: 'Fire Bolt', level: 0 }, { name: 'Sleep', level: 1 }] as never } };
const CHANGES: ReadonlyArray<[string, string, OriginChange, Partial<BuilderState>?]> = [
  ['High Elf to Hill Dwarf', 'Fighter', { what: 'species', state: { species: { name: 'Dwarf', subspecies: 'Hill Dwarf' } } }],
  ['High Elf Monk to Hill Dwarf', 'Monk', { what: 'species', state: { species: { name: 'Dwarf', subspecies: 'Hill Dwarf' } } }],
  ['Hill Dwarf to Human', 'Cleric', { what: 'species', state: { species: { name: 'Human' }, languages: ['Giant'] } }, { species: { name: 'Dwarf', id: 'dwarf', subspecies: 'Hill Dwarf' } }],
  ['Fighter to Wizard', 'Fighter', WIZARD],
  ['Fighter to Wizard, the gear kept', 'Fighter', { ...WIZARD, keepGear: true }],
  ['Wizard to Cleric', 'Wizard', { what: 'class', state: { cls: { name: 'Cleric', level: 5, hitDie: 8, subclass: 'Life Domain' }, classSkills: ['Medicine', 'Persuasion'] } }, { spells: [{ name: 'Fire Bolt', level: 0 }, { name: 'Magic Missile', level: 1 }] as never }],
  ['Fighter to Barbarian, who is faster', 'Fighter', { what: 'class', state: { cls: { name: 'Barbarian', level: 5, hitDie: 12, subclass: 'Path of the Berserker' } } }],
  ['Acolyte to Scout', 'Wizard', { what: 'background', state: { background: { name: 'Scout' } } }],
];

describe.each(Object.entries(LIBRARIES))('with %s', (_name, library) => {
  it.each(CHANGES)('%s: what the page says is what the sheet holds', (_what, className, change, over) => {
    const before = character(library, className, over);
    const plan = planChange(before, change, library);
    // As the window saves it, and as it is read again.
    const cls = change.state.cls?.name;
    const rolled = { 5: 2 };
    const made = cls ? withHitDieRolls(plan.sheet, cls, rolled).sheet : plan.sheet;
    const saved = JSON.parse(JSON.stringify(settleDerivedStats(made))) as Sheet;
    const said = plan.rows.map((r) => (r.what === 'hitPoints' && cls ? { ...r, to: withHitDieRolls(plan.preview, cls, rolled).sheet.hp!.maximum } : r));

    for (const [kind, read] of Object.entries(NAMES)) {
      const of = (group: ChangedRow['group']) => said.filter((r) => r.what === kind && r.group === group).map((r) => r.name);
      expect.soft(less(of('added'), less(read(saved), read(before))), `${kind} said to come`).toEqual([]);
      expect.soft(less(of('taken'), less(read(before), read(saved))), `${kind} said to go`).toEqual([]);
      expect.soft(less(read(saved), [...read(before), ...of('added')]), `${kind} that came unsaid`).toEqual([]);
      expect.soft(less(read(before), [...read(saved), ...of('taken')]), `${kind} that went unsaid`).toEqual([]);
      expect.soft(of('kept').filter((n) => !read(saved).includes(n)), `${kind} said to stay`).toEqual([]);
    }
    const [was, is] = [FIGURES(before), FIGURES(saved)];
    const figures = Object.fromEntries(said.filter((r) => r.group === 'changed' && r.what !== 'hitDie' && r.from !== r.to).map((r) => [`${r.what} ${r.name}`, [r.from, r.to]]));
    expect(figures).toEqual(Object.fromEntries(Object.keys(is).filter((k) => was[k] !== is[k]).map((k) => [k, [was[k], is[k]]])));
  });
});

it('a Hill Dwarf has the traits of the Dwarf too, and a hit point a level', () => {
  for (const library of Object.values(LIBRARIES)) {
    const before = character(library, 'Fighter');
    const { sheet } = planChange(before, { what: 'species', state: { species: { name: 'Dwarf', subspecies: 'Hill Dwarf' } } }, library);
    expect(sheet.featuresAndTraits!.map(feature)).toEqual(expect.arrayContaining(['Dwarven Toughness', 'Dwarven Resilience', 'Dwarven Combat Training', 'Stonecunning']));
    // One for Constitution's bonus and one for the trait.
    expect(sheet.hp!.maximum).toBe(before.hp!.maximum + 5 + 5);
  }
});
