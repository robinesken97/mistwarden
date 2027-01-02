// Added for Mistwarden on 2026-12-26.
/**
 * The net under the builder and the level-up: each of the SRD's twelve classes with its SRD subclass, with every species and
 * its default equipment, built at 1st level and raised to 20th, on the library as the seeds make it (fixtures/srdLibrary.json)
 * and the SRD mappings alone. What the sheet says must be right without a hand on it. The expected numbers are written here
 * from SRD 5.1, never taken from the functions under test.
 */

import { describe, expect, it } from 'vitest';
import library from './fixtures/srdLibrary.json';
import blank from './fixtures/blankSheet.json';
import { asiLevels, buildCharacter, emptyBuilderState, grantOffersForBuild, type BuildContext, type BuilderState } from '@/utils/characterBuilder';
import { featureText, levelPreview, levelUp, prepareLevelUpWithOffers, type LevelUpChoices, type LibraryClass, type LibrarySubclass } from '@/utils/levelUp';
import { sheetChoices } from '@/utils/rules/effects/choices';
import { plainLine } from '@/utils/plainText';
import { SRD_FEATURES, FEATURE_BLOCK_KEYS, baseFeatureName, mappingKeyParts, resolveMapping, srdMappingByName, usesUnlimited } from '@/utils/rules/effects';
import { formulaValue } from '@/utils/rules/effects/formula';
import { fifthEditionPreparedMax } from '@/utils/rules/fifthEdition';
import { settleDerivedStats } from '@/utils/sheetMechanics';
import { readFeatureEntries, type FeatureEntry } from '@/utils/featureEntries';
import type { BackgroundRow, SpeciesRow } from '@/types/characterOptions';
import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';

const row = <T,>(r: object) => ({ ...r, source: 'srd', id: (r as { name: string }).name }) as unknown as T;
const CLASSES = library.classes.map((c) => row<LibraryClass & { id: string; description: string }>(c));
const SUBCLASSES = library.subclasses.map((c) => row<LibrarySubclass>(c));
const SPECIES = library.species.map((c) => row<SpeciesRow>(c));
const BACKGROUND = row<BackgroundRow>(library.backgrounds[0]);

const subclassOf = (cls: LibraryClass) => SUBCLASSES.find((s) => s.className === cls.name)!;

/** One species with each of its subspecies. */
const PEOPLES = SPECIES.flatMap((s) => (s.data.subspecies.length ? s.data.subspecies.map((x) => ({ species: s, subspecies: x.name as string | undefined })) : [{ species: s, subspecies: undefined }]));

interface Built { sheet: FifthEditionCharacterData; level: number }

function stateFor(cls: LibraryClass, species: SpeciesRow, subspecies: string | undefined): BuilderState {
  return {
    ...emptyBuilderState(), method: 'standard', base: { strength: 15, dexterity: 14, constitution: 13, intelligence: 12, wisdom: 10, charisma: 8 },
    species: { name: species.name, id: species.name, subspecies },
    cls: { name: cls.name, id: cls.name, level: 1, hitDie: cls.progression.hitDie, subclass: cls.progression.subclassLevel === 1 ? subclassOf(cls).name : undefined },
    background: { name: BACKGROUND.name, id: BACKGROUND.name },
    name: 'Net',
  };
}

const contextFor = (cls: LibraryClass, species: SpeciesRow): BuildContext => ({
  species, background: BACKGROUND, cls, subclass: subclassOf(cls), library: CLASSES, mappings: [],
});

/** Built at 1st level, then raised one level at a time: the sheet at every level. */
function raise(cls: LibraryClass, species: SpeciesRow, subspecies: string | undefined): Built[] {
  let sheet = buildCharacter(structuredClone(blank) as unknown as FifthEditionCharacterData, stateFor(cls, species, subspecies), contextFor(cls, species));
  const out: Built[] = [{ sheet, level: 1 }];
  const asi = asiLevels(cls.progression, 20);
  for (let level = 2; level <= 20; level++) {
    const choices: LevelUpChoices = {
      cls, hp: 'average', library: CLASSES, mappings: [], subclasses: SUBCLASSES,
      ...(level >= cls.progression.subclassLevel ? { subclass: subclassOf(cls) } : {}),
      ...(asi.includes(level) ? { asi: level === asi[0] ? { constitution: 2 } : { strength: 2 } } : {}),
    };
    // As the assistant saves it: the numbers that follow the sheet are written again.
    sheet = settleDerivedStats(levelUp(sheet, choices).sheet);
    out.push({ sheet, level });
  }
  return out;
}

const features = (sheet: FifthEditionCharacterData): FeatureEntry[] => readFeatureEntries(sheet.featuresAndTraits);
const mod = (sheet: FifthEditionCharacterData, a: 'strength' | 'dexterity' | 'constitution' | 'intelligence' | 'wisdom' | 'charisma') => Math.floor((sheet.stats[a].score - 10) / 2);

/**
 * SRD 5.1: each class's starting armor and shield (the first option of each line of its equipment), and how its Armor Class
 * goes. `base` with all of the Dexterity modifier (light or none), with at most 2 of it (medium), or without it (heavy).
 */
type Dex = 'all' | 'two' | 'none';
const WORN: Record<string, { base: number; dex: Dex; shield?: true; plus?: 'constitution' | 'wisdom'; armor?: string }> = {
  Barbarian: { base: 10, dex: 'all', plus: 'constitution' },
  Bard: { base: 11, dex: 'all', armor: 'Leather armor' },
  Cleric: { base: 14, dex: 'two', shield: true, armor: 'Scale mail' },
  Druid: { base: 11, dex: 'all', shield: true, armor: 'Leather armor' },
  Fighter: { base: 16, dex: 'none', shield: true, armor: 'Chain mail' },
  Monk: { base: 10, dex: 'all', plus: 'wisdom' },
  Paladin: { base: 16, dex: 'none', shield: true, armor: 'Chain mail' },
  Ranger: { base: 14, dex: 'two', armor: 'Scale mail' },
  Rogue: { base: 11, dex: 'all', armor: 'Leather armor' },
  // Draconic Resilience.
  Sorcerer: { base: 13, dex: 'all' },
  Warlock: { base: 11, dex: 'all', armor: 'Leather armor' },
  Wizard: { base: 10, dex: 'all' },
};

/** The standard array as the builder starts it (Dex 14, Con 13, Wis 10, Cha 8, Int 12), and each species' bonuses to them. */
const BASE = { dexterity: 14, constitution: 13, intelligence: 12, wisdom: 10, charisma: 8 };
type Scored = keyof typeof BASE;
const BONUS: Record<string, Partial<typeof BASE>> = {
  Dragonborn: { charisma: 1 }, 'Hill Dwarf': { constitution: 2, wisdom: 1 }, 'High Elf': { dexterity: 2, intelligence: 1 },
  'Rock Gnome': { intelligence: 2, constitution: 1 }, 'Half-Elf': { charisma: 2 }, 'Half-Orc': { constitution: 1 },
  Lightfoot: { dexterity: 2, charisma: 1 }, Human: { dexterity: 1, constitution: 1, intelligence: 1, wisdom: 1, charisma: 1 }, Tiefling: { intelligence: 1, charisma: 2 },
};
/** The modifier at a level: every class's first improvement (4th) is +2 Constitution here. */
const srdMod = (people: string, a: Scored, level: number) => Math.floor((BASE[a] + (BONUS[people][a] ?? 0) + (a === 'constitution' && level >= 4 ? 2 : 0) - 10) / 2);

function armorClass(cls: string, people: string, level: number): number {
  const worn = WORN[cls];
  const dex = srdMod(people, 'dexterity', level);
  return worn.base + (worn.dex === 'all' ? dex : worn.dex === 'two' ? Math.min(2, dex) : 0) + (worn.shield ? 2 : 0) + (worn.plus ? srdMod(people, worn.plus, level) : 0)
    // Primal Champion: +4 Constitution at 20th, +2 to the modifier.
    + (cls === 'Barbarian' && level === 20 ? 2 : 0);
}

/** SRD 5.1's class tables at 1st, 5th, 11th and 20th level. */
const AT = [1, 5, 11, 20];
const CANTRIPS: Record<string, number[]> = { Bard: [2, 3, 4, 4], Cleric: [3, 4, 5, 5], Druid: [2, 3, 4, 4], Sorcerer: [4, 5, 6, 6], Warlock: [2, 3, 4, 4], Wizard: [3, 4, 5, 5] };
const KNOWN: Record<string, number[]> = { Bard: [4, 8, 15, 22], Ranger: [0, 4, 7, 11], Sorcerer: [2, 6, 12, 15], Warlock: [2, 6, 11, 15] };
/** The ability a class prepares with, and how many levels count: all, or half (a paladin, from 2nd level). */
const PREPARES: Record<string, { ability: Scored; levels: (l: number) => number }> = {
  Cleric: { ability: 'wisdom', levels: (l) => l }, Druid: { ability: 'wisdom', levels: (l) => l },
  Wizard: { ability: 'intelligence', levels: (l) => l }, Paladin: { ability: 'charisma', levels: (l) => Math.floor(l / 2) },
};

const hitPoints = (sheet: FifthEditionCharacterData, cls: LibraryClass, subspecies: string | undefined, level: number) => {
  const die = cls.progression.hitDie;
  const each = mod(sheet, 'constitution') + (subspecies === 'Hill Dwarf' ? 1 : 0) + (cls.name === 'Sorcerer' ? 1 : 0);
  return die + (level - 1) * (die / 2 + 1) + level * each;
};

// SRD 5.1, each class's table.
const FULL = ['2', '3', '42', '43', '432', '433', '4331', '4332', '43331', '43332', '433321', '433321', '4333211', '4333211', '43332111', '43332111', '433321111', '433331111', '433332111', '433332211'];
const HALF = ['', '2', '3', '3', '42', '42', '43', '43', '432', '432', '433', '433', '4331', '4331', '4332', '4332', '43331', '43331', '43332', '43332'];
const slotText = (sheet: FifthEditionCharacterData) => Object.values(sheet.spellcasting?.slots ?? {}).map((s) => s.total).join('').replace(/0+$/, '');
const SLOTS: Record<string, string[]> = { Bard: FULL, Cleric: FULL, Druid: FULL, Sorcerer: FULL, Wizard: FULL, Paladin: HALF, Ranger: HALF };
const PACT_COUNT = (l: number) => (l === 1 ? 1 : l < 11 ? 2 : l < 17 ? 3 : 4);
const PACT_LEVEL = (l: number) => Math.min(5, Math.ceil(l / 2));

const at = (l: number, steps: Array<[number, number]>) => steps.reduce((n, [from, value]) => (l >= from ? value : n), 0);
/** Feature base name → its uses (or pool) by class level; 0 while not had. */
const USES: Record<string, Record<string, (l: number, s: FifthEditionCharacterData) => number | undefined>> = {
  Barbarian: { rage: (l) => at(l, [[1, 2], [3, 3], [6, 4], [12, 5], [17, 6]]) },
  Bard: { 'bardic inspiration': (_, s) => Math.max(1, mod(s, 'charisma')) },
  Cleric: { 'channel divinity': (l) => at(l, [[2, 1], [6, 2], [18, 3]]) },
  Druid: { 'wild shape': (l) => at(l, [[2, 2]]) },
  Fighter: { 'second wind': () => 1, 'action surge': (l) => at(l, [[2, 1], [17, 2]]), indomitable: (l) => at(l, [[9, 1], [13, 2], [17, 3]]) },
  Monk: { ki: (l) => (l < 2 ? 0 : l) },
  Paladin: { 'lay on hands': (l) => 5 * l, 'channel divinity': (l) => (l < 3 ? 0 : 1), 'divine sense': (_, s) => Math.max(0, 1 + mod(s, 'charisma')), 'cleansing touch': (l, s) => (l < 14 ? 0 : Math.max(1, mod(s, 'charisma'))) },
  Sorcerer: { 'font of magic': (l) => (l < 2 ? 0 : l) },
  Warlock: {},
  Wizard: { 'arcane recovery': () => 1 },
  Ranger: {},
  Rogue: { 'stroke of luck': (l) => (l < 20 ? 0 : 1) },
};

const counted = (sheet: FifthEditionCharacterData, base: string) => Math.max(0, ...features(sheet)
  .filter((f) => baseFeatureName(f.name) === base).map((f) => (f.pool ? (typeof f.pool.max === 'number' ? f.pool.max : formulaValue(f.pool.max, sheet)) : f.uses?.max ?? 0)));

/** Entries whose name the SRD table knows for their origin, without the blocks it says. */
function unlinked(sheet: FifthEditionCharacterData): string[] {
  const seen = new Set<string>();
  return features(sheet).flatMap((f) => {
    if (!f.origin) return [`${f.name}: no origin`];
    // By its origin, else by its name alone (the Oath of Devotion's "Channel Divinity" is the classes').
    const mapping = resolveMapping(f.origin, f.name, [])?.mapping ?? srdMappingByName(f.name, ['class', 'subclass'])?.mapping;
    const base = baseFeatureName(f.name);
    // A count stands on the first entry of its name.
    if (!mapping || seen.has(base)) return [];
    seen.add(base);
    return FEATURE_BLOCK_KEYS.filter((k) => k !== 'effects' && k !== 'listSpells' && k !== 'note' && mapping[k] !== undefined && (f as unknown as Record<string, unknown>)[k] === undefined)
      // A block that starts later (a pool from 2nd level, a die by class level) waits for it.
      .filter((k) => !(mapping.level && (sheet.level ?? 1) < mapping.level) && k !== 'cost' && !(k === 'pool' && f.uses))
      // No use at all (Divine Sense with a Charisma of 8, a Rage without limit at 20th) is no count.
      .filter((k) => !(k === 'uses' && (formulaValue(mapping.uses!.max, sheet) < 1 || usesUnlimited(mapping.uses, sheet))))
      .map((k) => `${f.name}: no ${k}`);
  });
}

const MARKS = /\*\*|__|^\s*\||\|\s*-{3,}|^#{1,6}\s/m;

describe('the library itself', () => {
  it('has twelve classes, each with its SRD subclass', () => {
    expect(CLASSES).toHaveLength(12);
    for (const cls of CLASSES) expect(subclassOf(cls)).toBeDefined();
    expect(PEOPLES.length).toBe(9);
  });

  it('gives every subclass the features its SRD mappings speak of', () => {
    // The options of a choice are written by the choice; "Channel Divinity: Sacred Weapon" stands in Channel Divinity's text.
    const written = ['channel divinity: sacred weapon'];
    const missing = Object.keys(SRD_FEATURES).filter((k) => k.startsWith('subclass:')).flatMap((key) => {
      const { owner, name } = mappingKeyParts(key);
      const sub = SUBCLASSES.find((s) => s.name.toLowerCase() === owner);
      if (!sub || owner === 'hunter' || written.includes(key.slice(key.indexOf(owner) + owner.length + 1))) return [];
      return sub.progression.features.some((f) => baseFeatureName(f.name) === name) ? [] : [key];
    });
    expect(missing).toEqual([]);
  });

  it('shows no Markdown marks where a line is plain text', () => {
    const lines = [
      ...[...CLASSES, ...SUBCLASSES].flatMap((c) => Object.keys(c.featureTexts ?? {}).map((n) => `${c.name}/${n}: ${plainLine(featureText(c.featureTexts, n))}`)),
      ...SPECIES.flatMap((s) => Object.keys(s.featureTexts ?? {}).map((n) => `${s.name}/${n}: ${plainLine(s.featureTexts![n])}`)),
      `background: ${plainLine(featureText(BACKGROUND.featureTexts, BACKGROUND.data.feature!))}`,
    ];
    expect(lines.filter((l) => MARKS.test(l.slice(l.indexOf(': ') + 2)))).toEqual([]);
  });
});

describe.each(CLASSES.map((c) => [c.name, c] as const))('%s', (name, cls) => {
  it.each(PEOPLES.map((p) => [p.subspecies ?? p.species.name, p] as const))('%s, from 1st to 20th level', (_, { species, subspecies }) => {
    const wrong: string[] = [];
    const say = (level: number, what: string, got: unknown, want: unknown) => { if (JSON.stringify(got) !== JSON.stringify(want)) wrong.push(`${level} ${what}: ${JSON.stringify(got)}, not ${JSON.stringify(want)}`); };
    let before = { ...(structuredClone(blank) as unknown as FifthEditionCharacterData), level: 0, classes: [] };
    for (const { sheet, level } of raise(cls, species, subspecies)) {
      say(level, 'AC mode', sheet.acMode, 'computed');
      const people = subspecies ?? species.name;
      if (AT.includes(level)) {
        const i = AT.indexOf(level);
        // What the picker of this level says may be chosen: the level-up's preview of the sheet before it.
        const row = levelPreview(before, cls);
        say(level, 'AC', sheet.armorClass, armorClass(name, people, level));
        say(level, 'body armor', (sheet.inventory ?? []).find((r) => r.equipped && r.armor && r.armor.kind !== 'shield')?.name, WORN[name].armor);
        say(level, 'shield worn', (sheet.inventory ?? []).some((r) => r.equipped && r.armor?.kind === 'shield'), !!WORN[name].shield);
        say(level, 'cantrips known', row.cantripsKnown ?? 0, CANTRIPS[name]?.[i] ?? 0);
        say(level, 'spells known', row.spellsKnown ?? 0, KNOWN[name]?.[i] ?? 0);
        const prepares = PREPARES[name];
        // An Intelligence, Wisdom or Charisma the improvements leave alone here (Strength after the first).
        if (prepares && !(name === 'Paladin' && level < 2)) say(level, 'prepared maximum', fifthEditionPreparedMax(sheet).max, Math.max(1, srdMod(people, prepares.ability, level) + prepares.levels(level)));
      }
      say(level, 'hit points', sheet.hp?.maximum, hitPoints(sheet, cls, subspecies, level));
      say(level, 'hit dice', sheet.hitDice?.map((h) => h.maximum), [level]);
      if (SLOTS[name]) say(level, 'slots', slotText(sheet), SLOTS[name][level - 1]);
      if (name === 'Warlock') say(level, 'pact slots', [sheet.spellcasting?.pactSlots?.total, sheet.spellcasting?.pactSlots?.level], [PACT_COUNT(level), PACT_LEVEL(level)]);
      for (const [base, want] of Object.entries(USES[name])) if (!(base === 'rage' && level === 20) && !(base === 'wild shape' && level === 20)) say(level, `uses of ${base}`, counted(sheet, base), want(level, sheet));
      for (const problem of unlinked(sheet)) wrong.push(`${level} ${problem}`);
      for (const view of sheetChoices(sheet, [])) if (view.open > 0 && view.options.length === 0) wrong.push(`${level} ${view.name}: nothing to choose`);
      before = sheet as typeof before;
    }
    expect([...new Set(wrong)].join('\n')).toBe('');
  });

  it('offers no empty list and no held tool as a choice', () => {
    for (const { species, subspecies } of PEOPLES) {
      const state = { ...stateFor(cls, species, subspecies), cls: { ...stateFor(cls, species, subspecies).cls!, level: 20, subclass: subclassOf(cls).name } };
      const offers = grantOffersForBuild(state, contextFor(cls, species));
      expect(offers.filter((o) => o.from && o.from.length < o.count).map((o) => `${species.name}: ${o.feature}`)).toEqual([]);
    }
  });

  it('prepares what was picked, up to what it can prepare', () => {
    const state = stateFor(cls, SPECIES[0], undefined);
    const spells = [{ name: 'Test cantrip', level: 0 }, { name: 'Test spell', level: 1 }];
    const sheet = buildCharacter(structuredClone(blank) as unknown as FifthEditionCharacterData, { ...state, spells }, contextFor(cls, SPECIES[0]));
    const rowFor = sheet.spellcasting?.spells?.find((s) => s.name === 'Test spell');
    const prepares = ['Cleric', 'Druid', 'Wizard'].includes(name);
    expect(rowFor?.prepared ?? false).toBe(prepares);
    if (prepares) expect(fifthEditionPreparedMax(sheet).max).toBeGreaterThanOrEqual(1);
    // More than it can prepare: a class that prepares from its list keeps them, the step warns. Out of a wizard's book none is chosen for the player.
    const many = Array.from({ length: 12 }, (_, i) => ({ name: `Test spell ${i}`, level: 1 }));
    const full = buildCharacter(structuredClone(blank) as unknown as FifthEditionCharacterData, { ...state, spells: many }, contextFor(cls, SPECIES[0]));
    expect(full.spellcasting?.spells?.filter((s) => s.prepared && !s.alwaysPrepared)).toHaveLength(['Cleric', 'Druid'].includes(name) ? 12 : 0);
  });
});

describe('hit points in the level-up', () => {
  it('adds up line by line, each feature that adds to them by name', () => {
    for (const [name, subspecies, feature] of [['Fighter', 'Hill Dwarf', 'Dwarven Toughness'], ['Sorcerer', 'Hill Dwarf', 'Draconic Resilience']] as const) {
      const cls = CLASSES.find((c) => c.name === name)!;
      const species = SPECIES.find((s) => s.name === 'Dwarf')!;
      const sheet = buildCharacter(structuredClone(blank) as unknown as FifthEditionCharacterData, stateFor(cls, species, subspecies), contextFor(cls, species));
      const { entry, hpParts } = prepareLevelUpWithOffers(sheet, { cls, hp: { roll: 3 }, library: CLASSES, subclasses: SUBCLASSES, subclass: subclassOf(cls), asi: undefined, mappings: [] });
      expect(hpParts.map((p) => p.name)).toContain(feature);
      expect(hpParts.map((p) => p.name)).toContain('Dwarven Toughness');
      expect(hpParts[0].amount).toBe(3);
      expect(hpParts.reduce((sum, p) => sum + p.amount, 0)).toBe(entry.hpGain);
    }
  });
});

describe('a Life cleric made before the library named the domain spells', () => {
  it('gets the feature and its spells with the next level, listed in that level-up', () => {
    const cls = CLASSES.find((c) => c.name === 'Cleric')!;
    const full = subclassOf(cls);
    const before = { ...full, progression: { features: full.progression.features.filter((f) => f.name !== 'Domain Spells') } };
    const state = stateFor(cls, SPECIES[0], undefined);
    const old = buildCharacter(structuredClone(blank) as unknown as FifthEditionCharacterData, state, { ...contextFor(cls, SPECIES[0]), subclass: before });
    expect(old.spellcasting?.spells ?? []).toEqual([]);
    const sheet = levelUp(old, { cls, hp: 'average', library: CLASSES, subclasses: SUBCLASSES, mappings: [] }).sheet;
    expect(features(sheet).map((f) => f.name)).toContain('Domain Spells');
    expect(sheet.spellcasting?.spells?.filter((s) => s.alwaysPrepared).map((s) => s.name)).toEqual(['Bless', 'Cure Wounds']);
  });
});
