// Added for Mistwarden on 2027-01-02.
/** Another class or race gives every SRD character the features a new one has, and its undo the sheet from before as a whole: at once, or after what was changed since was named. */
import { describe, expect, it, vi } from 'vitest';
import { SRD_BACKGROUNDS } from '@/test/srdOrigins';
import type { BackgroundRow, SpeciesRow } from '@/types/characterOptions';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { buildCharacter, emptyBuilderState, previewBuild, type BuilderState } from '../characterBuilder';
import { levelUp, type LibraryClass, type LibrarySubclass } from '../levelUp';
import { planChange, storedState, type ChangeLibrary, type OriginChange } from '../originChange';
import { changedNames, changedSince, gearStays, wentBack } from '../originUndo';
import { readProficiencyGroups } from '../proficiencies';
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
    ...emptyBuilderState(), base: { strength: 15, dexterity: 14, constitution: 13, intelligence: 12, wisdom: 10, charisma: 8 }, name: 'Mara', species: { name: 'Elf', subspecies: 'High Elf' }, background: { name: 'Acolyte' }, languages: ['Draconic', 'Dwarvish', 'Giant'], cls: clsState(className, from),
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

const toClass = (name: string, level: number): OriginChange => ({ what: 'class', state: { cls: clsState(name, level) } });
const names = (sheet: Sheet) => sheet.featuresAndTraits!.map((f) => (typeof f === 'string' ? f : f.name));
/** The features a sheet has of the library's rows of these names, as their rows say. */
const given = (sheet: Sheet, owners: ReadonlyArray<string | undefined>) => sheet.featuresAndTraits!.flatMap((f) => (typeof f !== 'string' && f.origin && owners.includes(f.origin.owner) ? [f.name] : [])).sort();

/** `made`: a new character of what comes, whose features the changed one has to have, every one the page names among them. */
function expectFeaturesOf(before: Sheet, change: OriginChange, made: Sheet) {
  const plan = planChange(before, change, LIBRARY);
  const changed = stored(plan.sheet);
  const { cls: to, species } = change.state;
  const owners = to ? [to.name, to.subclass] : [species!.name, species!.subspecies];
  expect(given(changed, owners)).toEqual(given(made, owners));
  const { traits, subspecies } = LIBRARY.species.find((x) => x.name === species?.name)?.data ?? { traits: [], subspecies: [] };
  expect(given(made, owners)).toEqual(expect.arrayContaining([...traits, ...subspecies.flatMap((x) => (x.name === species?.subspecies ? x.traits : []))]));
  expect(names(changed)).toEqual(expect.arrayContaining(plan.rows.filter((row) => row.what === 'feature' && row.group !== 'taken').map((row) => row.name)));
  expect(changed, 'the change does something').not.toEqual(before);
}

// Eleven changes a test: on a busy machine more than the usual five seconds.
vi.setConfig({ testTimeout: 30_000 });
describe.each([1, 5, 11, 20])('at level %i', (level) => {
  const classes = new Map(LIBRARY.classes.map((c) => [c.name, build(c.name, level)]));
  const races = new Map(RACES.map((race) => [race, build('Fighter', level, { species: race })]));
  it.each(LIBRARY.classes.map((c) => c.name))('a %s to every other class has its features', (name) => {
    const before = played(classes.get(name)!);
    for (const to of LIBRARY.classes) if (to.name !== name) expectFeaturesOf(before, toClass(to.name, level), classes.get(to.name)!);
  });
  it.each(RACES)('$name $subspecies to every other race has its features', (race) => {
    const before = played(races.get(race)!);
    for (const to of RACES) if (to !== race) expectFeaturesOf(before, { what: 'species', state: { species: to } }, races.get(to)!);
  });
});


const toRace = (name: string, subspecies?: string): OriginChange => ({ what: 'species', state: { species: { name, subspecies } } });
const SCOUT: OriginChange = { what: 'background', state: { background: { name: 'Scout' } } };
/** The change as the server keeps it. */
const changedBy = (before: Sheet, change: OriginChange) => stored(planChange(before, change, LIBRARY).sheet);
/** As somebody saves the sheet later. */
const edited = (sheet: Sheet, by: (sheet: Any) => void): Sheet => { const copy = structuredClone(sheet) as Any; by(copy); return stored(copy as Sheet); };
/** What the undo writes. */
const back = (now: Sheet, saved: Sheet, before: Sheet) => stored(wentBack(now, saved, before));

describe('undo with nothing changed since: the sheet from before, no question', () => {
  const played5 = (name: string, race?: BuilderState['species']) => () => played(build(name, 5, race ? { species: race } : {}));
  const TWENTY: ReadonlyArray<[string, () => Sheet, OriginChange]> = [
    ['Fighter to Wizard', played5('Fighter'), toClass('Wizard', 5)], ['Wizard to Cleric', played5('Wizard'), toClass('Cleric', 5)], ['Cleric to Warlock', played5('Cleric'), toClass('Warlock', 5)],
    ['Warlock to Druid', played5('Warlock'), toClass('Druid', 5)], ['Monk to Barbarian', played5('Monk'), toClass('Barbarian', 5)], ['Rogue to Bard', played5('Rogue'), toClass('Bard', 5)],
    ['Sorcerer to Paladin', played5('Sorcerer'), toClass('Paladin', 5)], ['Ranger to Fighter', played5('Ranger'), toClass('Fighter', 5)],
    ['Fighter to Wizard, the gear kept', played5('Fighter'), { ...toClass('Wizard', 5), keepGear: true }], ['a level 1 Wizard to Fighter', () => played(build('Wizard', 1)), toClass('Fighter', 1)], ['a level 20 Druid to Rogue', () => played(build('Druid', 20)), toClass('Rogue', 20)],
    ['a new Bard nobody has played', () => stored(build('Bard', 1)), toClass('Monk', 1)], ['one at 5 hit points', () => edited(build('Fighter', 5), (s) => { s.hp.current = 5; }), toClass('Wizard', 5)], ['one at 0', () => edited(build('Fighter', 5), (s) => { s.hp.current = 0; s.deathSaves = { successes: 1, failures: 2 }; }), toClass('Wizard', 5)],
    ['High Elf to Hill Dwarf', played5('Fighter'), toRace('Dwarf', 'Hill Dwarf')], ['Hill Dwarf to Human', played5('Cleric', { name: 'Dwarf', subspecies: 'Hill Dwarf' }), toRace('Human')], ['High Elf Wizard to Half-Orc', played5('Wizard'), toRace('Half-Orc')], ['Tiefling to Dragonborn', played5('Sorcerer', { name: 'Tiefling' }), toRace('Dragonborn')],
    ['Acolyte to Scout', played5('Rogue'), SCOUT], ['Acolyte to Scout, a caster', played5('Wizard'), SCOUT],
  ];
  it.each(TWENTY)('%s', (_what, made, change) => {
    const before = made(), saved = changedBy(before, change);
    expect(saved).not.toEqual(before);
    expect(changedSince(saved, saved)).toEqual([]);
    expect(back(saved, saved, before)).toEqual(before);
    // Pressed again, the answer lost: nothing is left to take back.
    expect(changedSince(back(saved, saved, before), before)).toEqual([]);
  });
  it('is twenty changes', () => expect(TWENTY).toHaveLength(20));
});

describe('undo after a later save: what was changed since is named, and the sheet from before comes back', () => {
  const named = (list: Any[], name: string): Any => list.find((r) => r.name === name)!;
  const asked = (before: Sheet, change: OriginChange, by: (sheet: Any) => void, parts: string[]) => {
    const saved = changedBy(before, change), now = edited(saved, by);
    expect(changedSince(now, saved)).toEqual(parts);
    return { undone: back(now, saved, before), now, saved };
  };
  const wizard = () => played(build('Wizard', 5));

  describe('the inventory and the coins', () => {
    const fighter = () => edited(played(build('Fighter', 5)), (s) => { s.treasure = 'A map'; s.attacks.push({ name: 'Ring blow', attackBonus: 5, damage: '1d4', derivedFrom: { inventoryIndex: s.inventory.length - 1 } }); });
    const rows_ = (sheet: Sheet) => sheet.inventory!.map((r) => r.name);
    /** Each attack made from an item, with the item its place names. */
    const from = (sheet: Sheet) => sheet.attacks!.flatMap((a) => (a.derivedFrom?.inventoryIndex === undefined ? [] : [[a.name, sheet.inventory![a.derivedFrom.inventoryIndex]?.name]]));
    it('nothing changed since: as they were', () => {
      const before = fighter(), saved = changedBy(before, toClass('Wizard', 5));
      expect(rows_(saved)).not.toEqual(rows_(before));
      expect(gearStays(saved, saved)).toBe(false);
      expect(back(saved, saved, before)).toEqual(before);
    });
    it.each<[string, (sheet: Any) => void]>([
      ['an item found', (s) => s.inventory.unshift({ name: 'Ring of the well', quantity: 1, equipped: true, attuned: true })],
      ['an item identified', (s) => Object.assign(named(s.inventory, 'Silver key'), { name: 'Key of the sunken gate', rarity: 'rare' })],
      ['an item given away', (s) => { s.inventory = s.inventory.filter((r: Any) => r.name !== 'Silver key'); }],
      ['coins found', (s) => { s.currency.gp += 12; }],
      ['coins spent', (s) => { s.currency.gp = 0; }],
    ])('%s: both stay as they are, no question, the rest comes back', (_what, by) => {
      const before = fighter();
      const { undone, now, saved } = asked(before, toClass('Wizard', 5), (s) => {
        by(s);
        // The sheet moves the places of its attacks along.
        for (const a of s.attacks) if (a.name === 'Ring blow') a.derivedFrom.inventoryIndex = s.inventory.findIndex((r: Any) => r.name === 'Healing herbs');
        s.treasure = 'A map and a crown';
      }, []);
      expect(gearStays(now, saved)).toBe(true);
      expect(undone.inventory).toEqual(now.inventory);
      expect(undone.currency).toEqual(now.currency);
      expect(undone.treasure).toBe('A map and a crown');
      expect(from(undone)).toEqual([['Ring blow', 'Healing herbs']]);
      expect(undone.attacks!.map((a) => a.name)).toEqual(before.attacks!.map((a) => a.name));
      const { inventory: _i, currency: _c, treasure: _t, attacks: _a, originPicks: _p, armorClass: _ac, ...rest } = undone;
      expect(before).toMatchObject(rest);
      // Pressed again, the answer lost: nothing is left to take back.
      expect(changedSince(undone, back(undone, saved, before))).toEqual([]);
    });
    it('what the first class started with is gone, so nothing bought later under its name goes with a next change', () => {
      const before = fighter(), saved = changedBy(before, toClass('Wizard', 5));
      const went = rows_(before).find((name) => !rows_(saved).includes(name))!;
      const undone = back(edited(saved, (s) => s.inventory.push({ name: went, quantity: 1 })), saved, before);
      expect(rows_(changedBy(undone, toClass('Monk', 5)))).toContain(went);
      // What the change left alone is still known as the starting gear.
      const kept = changedBy(before, { ...toClass('Wizard', 5), keepGear: true });
      expect(back(edited(kept, (s) => { s.currency.gp += 1; }), kept, before).originPicks).toEqual(before.originPicks);
    });
  });
  it('two changes, the newer undone first: no question either time', () => {
    const first = played(build('Fighter', 5)), second = changedBy(first, toClass('Wizard', 5)), third = changedBy(second, toRace('Dwarf', 'Hill Dwarf'));
    const once = back(third, third, second);
    expect(changedSince(once, second)).toEqual([]);
    expect(back(once, second, first)).toEqual(first);
  });
  it('two changes, the older undone first: the newer one is named, and goes with it', () => {
    const first = played(build('Fighter', 5)), second = changedBy(first, toClass('Wizard', 5)), third = changedBy(second, toRace('Dwarf', 'Hill Dwarf'));
    expect(changedSince(third, second)).toEqual(expect.arrayContaining(['Race', 'Features', 'Ability scores', 'Hit point maximum']));
    expect(back(third, second, first)).toEqual(first);
  });
  it('the note of typed names, which the server writes with every save, is no change of its own', () => {
    const saved = changedBy(played(build('Fighter', 5)), toRace('Dwarf', 'Hill Dwarf'));
    const now = edited(saved, (s) => { s.typedNames = ['features|blessing of the harbour']; s.featuresAndTraits.push({ name: 'Blessing of the Harbour', description: 'Typed.' }); });
    expect(changedSince(now, saved)).toEqual(['Features']);
  });
  it('a language and a cantrip added again are there once', () => {
    const before = played(build('Cleric', 5));
    const { undone } = asked(before, toClass('Wizard', 5), (s) => {
      s.proficienciesAndLanguages = [...s.proficienciesAndLanguages, 'Celestial'];
      s.spellcasting.cantrips = [...s.spellcasting.cantrips, 'Sacred Flame'];
    }, ['Proficiencies', 'Spells']);
    expect(undone).toEqual(before);
  });
  it('a subclass picked later', () => {
    const before = played(build('Fighter', 5));
    const saved = changedBy(before, { what: 'class', state: { cls: { name: 'Wizard', level: 5, hitDie: 6 } } });
    const now = edited(saved, (s) => { s.classes[0].subclass = 'School of Evocation'; });
    expect(changedSince(now, saved)).toEqual(['Class']);
    expect(back(now, saved, before)).toEqual(before);
  });
  it('a sheet without spellcasting has none again', () => {
    const { spellcasting: _none, ...bare } = build('Fighter', 5) as Any;
    const before = stored(bare as Sheet), saved = changedBy(before, toClass('Wizard', 5));
    expect(before).not.toHaveProperty('spellcasting');
    expect(back(saved, saved, before)).toEqual(before);
    const now = edited(saved, (s) => { s.spellcasting.slots[1].expended = 1; });
    expect(changedSince(now, saved)).toEqual(['Spells']);
    expect(back(now, saved, before)).toEqual(before);
  });
  it('a long rest between: its hit points stay won, what was spent before the change is spent again, and said', () => {
    const before = wizard(), maximum = before.hp!.maximum;
    const { undone, saved } = asked(before, toClass('Fighter', 5), (s) => {
      s.hp.current = s.hp.maximum; s.conditions = []; s.longRest = { at: '2027-01-02T08:00:00Z' };
      for (const die of s.hitDice) die.remaining = die.maximum;
      for (const f of s.featuresAndTraits) if (f.uses) f.uses.used = 0;
    }, expect.arrayContaining(['Hit Dice', 'Features', 'Last long rest']) as never);
    expect(undone).toEqual({ ...before, conditions: [], hp: { ...before.hp, current: Math.min(maximum, before.hp!.current + saved.hp!.maximum - saved.hp!.current) } });
  });
  it('what happens in play is not asked about and stays', () => {
    const before = edited(played(build('Fighter', 5)), (s) => { s.hp.current = 30; });
    const { undone, now } = asked(before, toClass('Wizard', 5), (s) => {
      s.hp.current -= 4; s.hp.temporary = 7; s.conditions = ['Poisoned', 'Prone']; s.exhaustionLevel = 2; s.inspiration = 1; s.deathSaves = { successes: 1, failures: 0 };
      s.experiencePoints = 6600; s.activeEffects = [{ id: 'e1', name: 'Bless' }]; s.grantedDice = [{ id: 'd1', die: 'd6', name: 'Bardic Inspiration' }]; s.concentration = { spell: 'Bless' };
    }, []);
    const { conditions, exhaustionLevel, inspiration, deathSaves, experiencePoints, activeEffects, grantedDice, concentration } = now;
    expect([experiencePoints, activeEffects?.length, grantedDice?.length, !!concentration]).toEqual([6600, 1, 1, true]);
    expect(undone).toEqual({ ...before, conditions, exhaustionLevel, inspiration, deathSaves, experiencePoints, activeEffects, grantedDice, concentration, hp: { ...before.hp, current: before.hp!.current - 4, temporary: 7 } });
  });
  it.each([['as many lost', 20, 24, 12, 8], ['as many healed', 20, 12, 18, 26], ['never over the maximum', 38, 12, 24, 39], ['who is up stays up', 5, 24, 2, 1], ['who is at 0 is at 0', 30, 24, 0, 0], ['healed from 0', 0, 0, 6, 6]])('hit points: %s', (_what, was, after, is, then) => {
    const at = (current: number, maximum: number) => ({ hp: { current, maximum, temporary: 0 } }) as Sheet;
    expect(wentBack(at(is, 27), at(after, 27), at(was, 39)).hp).toEqual({ current: then, maximum: 39, temporary: 0 });
  });
  it('a field from elsewhere is named too, the DM’s own mark on conditions is not', () => {
    expect(changedSince({ notes: 'new' } as never, {} as never)).toEqual(['Other notes']);
    expect(changedSince({ hiddenConditions: ['charmed'] } as never, {} as never)).toEqual([]);
  });
});

// Numbers from a seed: a sheet that fails fails again.
const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
/** What a sheet holds, its lists by what is in them: a change puts a row back at another place, and the boxes' entries one by one. */
const holds = (sheet: Sheet) => {
  const { levelUps: _l, originPicks: _o, hp: _h, proficienciesAndLanguages: _p, proficiencies: _b, ...rest } = sheet as Any;
  const order = (list: Any[]) => [...list].sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
  const words = Object.values(readProficiencyGroups(sheet)).join().split(',').map((x) => x.trim().toLowerCase().replace(/^and /, '')).filter(Boolean).sort();
  return { ...rest, words, featuresAndTraits: order(rest.featuresAndTraits), spellcasting: { ...rest.spellcasting, spells: order(rest.spellcasting?.spells ?? []), cantrips: order(rest.spellcasting?.cantrips ?? []) } };
};
describe('random characters, another class, race or background', () => {
  const cases = Array.from({ length: 60 }, (_, i) => {
    const r = random(i + 1), any = <T,>(list: readonly T[]): T => list[Math.floor(r() * list.length)];
    const level = 1 + Math.floor(r() * 20), from = any(LIBRARY.classes).name, species = any(RACES), background = any(LIBRARY.backgrounds).name, what = any(['class', 'species', 'background'] as const);
    const change = what === 'class' ? toClass(any(LIBRARY.classes.filter((c) => c.name !== from)).name, level)
      : what === 'species' ? { what, state: { species: any(RACES.filter((x) => x !== species)) } } : { what, state: { background: { name: any(LIBRARY.backgrounds.filter((b) => b.name !== background)).name } } };
    return { seed: i + 1, what, change: change as OriginChange, made: () => build(from, level, { species, background: { name: background } }) };
  });

  it.each(cases)('$seed: a played one loses nothing of its own that the page does not name, and the undo brings all of it', ({ change, made }) => {
    const before = played(made()), plan = planChange(before, change, LIBRARY), saved = stored(plan.sheet);
    expect(back(saved, saved, before)).toEqual(before);
    const told = (...kinds: string[]) => plan.rows.filter((row) => row.group === 'taken' && kinds.includes(row.what)).map((row) => row.name);
    const left = (sheet: Sheet) => new Set(names(sheet));
    for (const f of before.featuresAndTraits as Any[]) if (!left(saved).has(f.name)) {
      expect(told('feature', 'feat')).toContain(f.name);
      if (f.description?.endsWith('My own words.')) expect(told('ownText')).toContain(f.name);
    }
    for (const s of before.spellcasting!.spells!) if (!saved.spellcasting?.spells?.some((x) => x.name === s.name)) expect(told('spell')).toContain(s.name);
    for (const s of before.spellcasting!.cantrips!) if (!saved.spellcasting?.cantrips?.includes(s)) expect(told('spell')).toContain(s);
    for (const item of before.inventory!) if (!saved.inventory!.some((x) => x.name === item.name)) expect(told('item')).toContain(item.name);
    // Typed by hand, of no origin.
    for (const key of ['backstory', 'notes', 'conditions'] as const) expect((saved as Any)[key]).toEqual((before as Any)[key]);
    expect(names(saved)).toContain('Scar of the old war');
    expect(saved.inventory).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Silver key', notes: 'To what?' }), expect.objectContaining({ name: 'Healing herbs', quantity: 5 })]));
    expect(saved.attacks).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Old knife' })]));
    expect(saved.spellcasting!.spells).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'Song of the marsh', notes: 'For the front row' })]));
  });

  it.each(cases)('$seed: a new one changed there and back by hand holds what it held', ({ what, change, made }) => {
    const before = stored(made()), { improvements: _raised, ...picks } = storedState(before, LIBRARY);
    const fields = { class: picks, species: { species: picks.species, languages: picks.languages, grantPicks: picks.grantPicks, lessons: picks.lessons, speciesSkills: picks.speciesSkills, speciesChoices: picks.speciesChoices, speciesFeats: picks.speciesFeats }, background: { background: picks.background, backgroundSkills: picks.backgroundSkills, languages: picks.languages, grantPicks: picks.grantPicks, lessons: picks.lessons } };
    const again = changedBy(changedBy(before, change), { what, state: fields[what] } as OriginChange);
    expect(holds(again)).toEqual(holds(before));
    // The dice rolled with the old class are told as gone.
    if (what !== 'class') expect(again.hp).toEqual(before.hp);
  });

  it('a feature with the library’s own text goes without a word about texts', () => {
    expect(planChange(stored(build('Fighter', 5)), toClass('Wizard', 5), LIBRARY).rows.filter((row) => row.what === 'ownText')).toEqual([]);
  });
});

it('names what is another in the features, spells and attacks', () => {
  const then = { featuresAndTraits: [{ name: 'Rage', description: '' }, { name: 'Trance', description: '' }], spellcasting: { cantrips: ['Light'], spells: [] }, attacks: [{ name: 'Club' }] } as unknown as Sheet;
  const now = { featuresAndTraits: [{ name: 'Rage', description: 'Mine.' }, { name: 'Lucky', description: '' }], spellcasting: { cantrips: ['Light', 'Mending'], spells: [{ name: 'Shield', level: 1 }] }, attacks: [{ name: 'Club' }] } as unknown as Sheet;
  expect(changedNames(now, then)).toEqual({ Features: ['Rage changed', 'Lucky added', 'Trance removed'], Spells: ['Mending added', 'Shield added'], Attacks: [] });
});
