// Added for Mistwarden on 2027-01-02.
/** Undo of another class, species or background: the very same sheet, and after later saves that sheet with what came since. Every SRD class and race to every other, each with the features a new character has. */
import { describe, expect, it, vi } from 'vitest';
import { SRD_BACKGROUNDS } from '@/test/srdOrigins';
import type { BackgroundRow, SpeciesRow } from '@/types/characterOptions';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { buildCharacter, emptyBuilderState, previewBuild, type BuilderState } from '../characterBuilder';
import { changeBack } from '../changeBack';
import { levelUp, type LibraryClass, type LibrarySubclass } from '../levelUp';
import { OriginChangeError, planChange, type ChangeLibrary, type OriginChange } from '../originChange';
import { flattenProficiencyGroups, readProficiencyGroups } from '../proficiencies';
import { settleDerivedStats } from '../sheetMechanics';
import srdLibrary from './fixtures/srdLibrary.json';

type Sheet = FifthEditionCharacterData;
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const SPELLS = [
  ...['Fire Bolt', 'Light', 'Mage Hand'].map((name) => ({ name, level: 0, classes: ['Wizard', 'Sorcerer'] })), { name: 'Sacred Flame', level: 0, classes: ['Cleric'] },
  ...['Magic Missile', 'Shield', 'Sleep'].map((name) => ({ name, level: 1, classes: ['Wizard', 'Sorcerer'] })), ...['Bless', 'Cure Wounds'].map((name) => ({ name, level: 1, classes: ['Cleric'] })),
];
const rowsOf = <T,>(list: readonly unknown[]) => (list as Array<{ name: string }>).map((r) => ({ ...r, id: r.name.toLowerCase(), source: 'srd' })) as unknown as T[];
// As the server's importer stores the SRD.
const LIBRARY: ChangeLibrary & { subclasses: LibrarySubclass[] } = {
  species: rowsOf<SpeciesRow>(srdLibrary.species), backgrounds: [...rowsOf<BackgroundRow>(srdLibrary.backgrounds), SRD_BACKGROUNDS[1]], classes: rowsOf<LibraryClass>(srdLibrary.classes),
  subclasses: rowsOf<LibrarySubclass>(srdLibrary.subclasses), feats: [], mappings: [], spells: SPELLS,
};
const ABILITIES = ['strength', 'dexterity', 'constitution', 'intelligence', 'wisdom', 'charisma'] as const;
const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
const STARTER = {
  characterName: 'New Character', class: 'Fighter', level: 1, race: 'Human', proficiencyBonus: 2, acMode: 'computed', speedMode: 'computed', armorClass: 10, speed: 30, baseSpeed: 30, initiative: 0,
  stats: Object.fromEntries(ABILITIES.map((a) => [a, { score: 10, modifier: 0 }])), hp: { maximum: 10, current: 10, temporary: 0 }, hitDice: [],
  currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 }, inventory: [], featuresAndTraits: [], proficienciesAndLanguages: [], spellcasting: { class: '', ability: '', cantrips: [], spells: [], slots: Object.fromEntries(LEVELS.map((n) => [n, { total: 0, expended: 0 }])) },
} as unknown as Sheet;

const cls = (name: string) => LIBRARY.classes.find((c) => c.name === name)!;
const clsState = (name: string, level: number) => {
  const sub = LIBRARY.subclasses.find((s) => s.className === name)!;
  return { name, level, hitDie: cls(name).progression.hitDie, ...(level >= cls(name).progression.subclassLevel && { subclass: sub.name }) };
};
/** Every species, by its subspecies where it has some. */
const RACES = LIBRARY.species.flatMap((s) => (s.data.subspecies.length ? s.data.subspecies.map((x) => ({ name: s.name, subspecies: x.name })) : [{ name: s.name }]));

function build(className: string, level: number, over: Partial<BuilderState> = {}): Sheet {
  const from = Math.max(1, level - 1);
  const state: BuilderState = {
    ...emptyBuilderState(), name: 'Mara', species: { name: 'Elf', subspecies: 'High Elf' }, background: { name: 'Acolyte' }, languages: ['Draconic', 'Dwarvish', 'Giant'], cls: clsState(className, from),
    classSkills: (cls(className).progression.skillChoices?.from ?? []).filter((s) => !['Insight', 'Religion', 'Perception'].includes(s)).slice(0, cls(className).progression.skillChoices?.count),
    improvements: Object.fromEntries([4, 8, 12, 16, 19].map((n, i) => [n, { mode: 'one' as const, abilities: [ABILITIES[i % 3]], feat: null }])), ...over,
  };
  const context = {
    species: LIBRARY.species.find((s) => s.name === state.species?.name), background: LIBRARY.backgrounds.find((b) => b.name === state.background?.name), cls: cls(className),
    subclass: LIBRARY.subclasses.find((s) => s.name === state.cls?.subclass), library: [...LIBRARY.classes], feats: [], mappings: [], spellLibrary: SPELLS,
  };
  const grantPicks = Object.fromEntries(previewBuild(state, context).offers.map((o) => [o.id, (o.from ?? ['Own tools']).slice(0, o.count)]));
  const made = buildCharacter(STARTER, { ...state, grantPicks }, context);
  // The last level on record, its hit die rolled.
  return from === level ? made : levelUp(made, { cls: cls(className), hp: { roll: 3 }, library: [...LIBRARY.classes], subclasses: LIBRARY.subclasses, spellLibrary: SPELLS, at: new Date('2027-01-02T10:00:00Z') }).sheet;
}

/** As the server keeps a sheet and sends it again: JSON, its keys in another order. */
const stored = (sheet: Sheet): Sheet => JSON.parse(JSON.stringify(settleDerivedStats(sheet), (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))) : v)));

/** A sheet in play for a while: texts of the person's own, things spent, spells prepared, rows that do not say whose they are. */
function played(made: Sheet): Sheet {
  const sheet = structuredClone(made) as Any;
  const casting = sheet.spellcasting;
  casting.spells = [...casting.spells ?? [], { name: 'Shield', level: 1, class: sheet.class, prepared: true }, { name: 'Sleep', level: 1 }, { name: 'Bless', level: 1, prepared: true }, { name: 'Song of the marsh', level: 1, prepared: true, notes: 'For the front row' }];
  casting.cantrips = [...casting.cantrips ?? [], 'Mage Hand', 'Sacred Flame'];
  for (const slot of Object.values(casting.slots ?? {}) as Any[]) slot.expended = Math.min(2, slot.total);
  if (casting.pactSlots) casting.pactSlots.expended = 1;
  sheet.featuresAndTraits = sheet.featuresAndTraits.map((f: Any | string, i: number) => {
    const row: Any = typeof f === 'string' ? { name: f } : { ...f };
    return { ...row, ...(i % 2 === 0 && { description: `${row.description ?? ''} My own words.` }), ...(row.uses && { uses: { ...row.uses, used: 1 } }), ...(row.pool && { pool: { ...row.pool, used: 1 } }) };
  });
  sheet.featuresAndTraits.push({ name: 'Scar of the old war', description: 'Typed by hand.', uses: { max: 3, used: 2, recharge: 'long' } });
  sheet.inventory.push({ name: 'Silver key', quantity: 1, notes: 'To what?' }, { name: 'Healing herbs', quantity: 5 });
  sheet.attacks = [...sheet.attacks ?? [], { name: 'Old knife', attackBonus: 3, damage: '1d4 + 1' }];
  for (const die of sheet.hitDice) die.remaining = Math.max(0, (die.remaining ?? die.maximum) - 1);
  return stored({ ...sheet, hp: { ...sheet.hp, current: Math.ceil(sheet.hp.maximum / 3) }, backstory: 'Born in a storm.', notes: 'Owes the smith 5 gp.', conditions: ['Poisoned'] } as Any as Sheet);
}

/** What has nothing to do with an origin, as a person saves it later. */
const later = (sheet: Sheet): Sheet => {
  const edited = structuredClone(sheet) as Any;
  edited.backstory = 'Born in a storm, at sea.';
  edited.currency.gp += 12;
  edited.experiencePoints = 450;
  edited.hp.temporary = 7;
  edited.conditions = [...edited.conditions, 'Prone'];
  edited.inventory = [{ name: 'Map of the marsh', quantity: 1 }, ...edited.inventory.filter((i: Any) => i.name !== 'Silver key').map((i: Any) => (i.name === 'Healing herbs' ? { ...i, quantity: 3 } : i)), { name: 'Rope, silk', quantity: 1 }];
  edited.featuresAndTraits = edited.featuresAndTraits.map((f: Any) => (f.name === 'Scar of the old war' ? { ...f, uses: { ...f.uses, used: 3 } } : f));
  edited.attacks = edited.attacks.map((a: Any) => (a.derivedFrom?.inventoryIndex === undefined ? a : { ...a, derivedFrom: { ...a.derivedFrom, inventoryIndex: a.derivedFrom.inventoryIndex + 1 } }));
  edited.activeEffects = [{ id: 'e1', name: 'Blessed by the well' }];
  edited.spellcasting.spells = [...edited.spellcasting.spells.map((s: Any) => (s.notes ? { ...s, notes: 'For the back row', prepared: false } : s)), { name: 'Hex of my own', level: 1 }];
  edited.savingThrows.charisma = { ...edited.savingThrows.charisma, bonus: edited.savingThrows.charisma.bonus + 1 };
  edited.skills.religion = { ...edited.skills.religion, expertise: true, bonus: edited.skills.religion.bonus + edited.proficiencyBonus + 1 };
  const groups = readProficiencyGroups(edited);
  edited.proficiencies = { ...groups, languages: [groups.languages, 'Old Tongue'].filter(Boolean).join(', ') };
  edited.proficienciesAndLanguages = flattenProficiencyGroups(edited.proficiencies);
  return stored(edited as Sheet);
};

const toClass = (name: string, level: number): OriginChange => ({ what: 'class', state: { cls: clsState(name, level) } });
const names = (sheet: Sheet) => sheet.featuresAndTraits!.map((f) => (typeof f === 'string' ? f : f.name));
/** The features a sheet has of the library's rows of these names, as their rows say. */
const given = (sheet: Sheet, owners: ReadonlyArray<string | undefined>) => sheet.featuresAndTraits!.flatMap((f) => (typeof f !== 'string' && f.origin && owners.includes(f.origin.owner) ? [f.name] : [])).sort();

/** `made`: a new character of what comes, whose features the changed one has to have, every one the page names among them. */
function expectUndone(before: Sheet, change: OriginChange, made: Sheet) {
  const plan = planChange(before, change, LIBRARY);
  const changed = stored(plan.sheet);
  const { cls: to, species } = change.state;
  const owners = to ? [to.name, to.subclass] : [species!.name, species!.subspecies];
  expect(given(changed, owners)).toEqual(given(made, owners));
  const { traits, subspecies } = LIBRARY.species.find((x) => x.name === species?.name)?.data ?? { traits: [], subspecies: [] };
  expect(given(made, owners)).toEqual(expect.arrayContaining([...traits, ...subspecies.flatMap((x) => (x.name === species?.subspecies ? x.traits : []))]));
  expect(names(changed)).toEqual(expect.arrayContaining(plan.rows.filter((row) => row.what === 'feature' && row.group !== 'taken').map((row) => row.name)));
  expect(changed, 'the change does something').not.toEqual(before);
  expect(changeBack(changed, before, changed)).toEqual(before);
  expect(changeBack(later(changed), before, changed)).toEqual(later(before));
}

// Eleven changes a test: on a busy machine more than the usual five seconds.
vi.setConfig({ testTimeout: 30_000 });
describe.each([1, 5, 11, 20])('at level %i', (level) => {
  const classes = new Map(LIBRARY.classes.map((c) => [c.name, build(c.name, level)]));
  const races = new Map(RACES.map((race) => [race, build('Fighter', level, { species: race })]));
  it.each(LIBRARY.classes.map((c) => c.name))('a %s to every other class and back', (name) => {
    const before = played(classes.get(name)!);
    for (const to of LIBRARY.classes) if (to.name !== name) expectUndone(before, toClass(to.name, level), classes.get(to.name)!);
  });
  it.each(RACES)('$name $subspecies to every other race and back', (race) => {
    const before = played(races.get(race)!);
    for (const to of RACES) if (to !== race) expectUndone(before, { what: 'species', state: { species: to } }, races.get(to)!);
  });
});

describe('after a later save', () => {
  /** What stands on the sheet once `to` was taken, `since` was saved and the change was undone. */
  const back = (before: Sheet, to: OriginChange, since: (sheet: Any) => Any | void) => {
    const changed = stored(planChange(before, to, LIBRARY).sheet);
    const now = structuredClone(changed) as Any;
    return changeBack(stored((since(now) ?? now) as Sheet), before, changed) as Any;
  };
  const note = (s: Any) => { s.backstory = 'Something else.'; };
  const named = (list: Any[], name: string): Any => list.find((r) => r.name === name)!;

  it('spells keep what they were: prepared, without a class, and a cantrip by its bare name', () => {
    const wizard = build('Wizard', 1, { spells: ['Magic Missile', 'Shield'].map((name) => ({ name, level: 1 })) as never }) as Any;
    named(wizard.spellcasting.spells, 'Shield').prepared = true;
    wizard.spellcasting.spells.push({ name: 'Sleep', level: 1 });
    wizard.spellcasting.cantrips = ['Mage Hand'];
    const before = stored(wizard as Sheet);
    const undone = back(before, toClass('Cleric', 1), note);
    expect(undone.spellcasting).toEqual(before.spellcasting);
  });
  it('spent uses, slots and hit dice move by what came since, to their ends at most', () => {
    const before = played(build('Cleric', 5)) as Any;
    const third = before.spellcasting.slots[3].expended;
    expect(third).toBe(2);
    const undone = back(before as Sheet, toClass('Wizard', 5), (s) => { s.spellcasting.slots[1].expended += 1; s.spellcasting.slots[3].expended = 2; s.hitDice[0].remaining -= 1; });
    expect(undone.spellcasting.slots[1].expended).toBe(before.spellcasting.slots[1].expended + 1);
    expect(undone.spellcasting.slots[3].expended).toBe(third);
    expect(undone.hitDice[0]).toEqual({ ...before.hitDice[0], remaining: before.hitDice[0].remaining - 1 });
    const fighter = played(build('Fighter', 5));
    // A class without slots that spent the other one's has none of them left over.
    expect(back(fighter, toClass('Wizard', 5), (s) => { s.spellcasting.slots[1].expended = 4; }).spellcasting.slots).toEqual(fighter.spellcasting!.slots);
  });
  it('hit points lose what was lost since, not what the change could not take', () => {
    const fighter = build('Fighter', 5);
    const low = stored({ ...fighter, hp: { ...fighter.hp!, current: 5 } });
    const maximum = low.hp!.maximum;
    expect(back(low, toClass('Wizard', 5), note).hp).toEqual(low.hp);
    expect(back(low, toClass('Wizard', 5), (s) => { expect(s.hp.current).toBe(1); s.hp.current = 9; }).hp).toEqual({ ...low.hp, current: 13 });
    expect(back(low, toClass('Wizard', 5), (s) => { s.hp.current = 0; }).hp.current).toBe(0);
    expect(back(low, toClass('Wizard', 5), (s) => { s.hp.maximum += 3; }).hp.maximum).toBe(maximum + 3);
  });
  it('a score somebody raised stays raised on the old bonuses, and its save and skills follow', () => {
    const before = played(build('Fighter', 5));
    const undone = back(before, { what: 'species', state: { species: { name: 'Dwarf', subspecies: 'Hill Dwarf' } } }, (s) => {
      s.stats.dexterity = { score: s.stats.dexterity.score + 2, modifier: s.stats.dexterity.modifier + 1 };
      s.scoreParts.dexterity.base += 2;
      s.savingThrows.dexterity.bonus += 1;
      s.skills.stealth.bonus += 1;
    });
    expect(undone.stats).toEqual({ ...before.stats, dexterity: { score: before.stats.dexterity.score + 2, modifier: before.stats.dexterity.modifier + 1 } });
    expect(undone.scoreParts.dexterity).toEqual({ ...before.scoreParts!.dexterity, base: before.scoreParts!.dexterity!.base + 2 });
    expect(undone.savingThrows).toEqual({ ...before.savingThrows, dexterity: { ...before.savingThrows!.dexterity, bonus: before.savingThrows!.dexterity!.bonus + 1 } });
    expect(undone.skills.stealth.bonus).toBe(before.skills!.stealth!.bonus + 1);
  });
  it('a row of the new class goes with it once used, and stays once somebody rewrote it', () => {
    const before = played(build('Fighter', 1));
    const names = (s: Any) => s.featuresAndTraits.map((f: Any) => f.name);
    expect(names(back(before, toClass('Barbarian', 1), (s) => { named(s.featuresAndTraits, 'Rage').uses.used = 1; }))).toEqual(names(before));
    expect(names(back(before, toClass('Barbarian', 1), (s) => { named(s.featuresAndTraits, 'Rage').description = 'Mine.'; }))).toEqual(expect.arrayContaining([...names(before), 'Rage']));
  });
  it('an order somebody gave the features since stays', () => {
    const before = played(build('Fighter', 1)) as Any;
    const undone = back(before as Sheet, toClass('Wizard', 1), (s) => { s.featuresAndTraits.reverse(); });
    const names = undone.featuresAndTraits.map((f: Any) => f.name) as string[];
    expect([...names].sort()).toEqual(before.featuresAndTraits.map((f: Any) => f.name).sort());
    expect(names.indexOf('Scar of the old war')).toBeLessThan(names.indexOf('Darkvision'));
  });
  it('is refused once the level or what was changed is another again', () => {
    const before = build('Fighter', 5);
    expect(() => back(before, toClass('Wizard', 5), (s) => { s.level = 6; })).toThrow(OriginChangeError);
    expect(() => back(before, toClass('Wizard', 5), (s) => { s.class = 'Cleric'; })).toThrow(OriginChangeError);
    expect(back(before, toClass('Wizard', 5), (s) => { s.race = 'Golden Elf'; })).toMatchObject({ race: 'Golden Elf', class: 'Fighter' });
  });
});
