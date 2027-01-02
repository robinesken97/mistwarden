// Added for Mistwarden on 2027-01-02.
// ============================================
// Another class, subclass, species, subspecies or background for a 5E sheet
// that is played already: what the old one gave goes, what the new one gives
// comes, everything else stays. Pure: no React, no requests.
//
// The creator's own engine (characterBuilder.ts, levelUp.ts) says what an
// origin gives: it builds the character once with the old one and once with
// the new, and the difference between the two is made on the sheet. A skill
// that two origins give stands in both, so it stays; what stands in neither
// is the person's own and stays too.
//
// The levels the sheet can take back are changed one by one (undo, change,
// record again), so that Remove level works on what the new class gave.
//
// Rules: SRD 5.1. Which picks were whose: originPicks.ts.
// ============================================

import type { FifthEditionCharacterData, FifthEditionClassLevel, FifthEditionInventoryItem, FifthEditionSkills, FifthEditionSpell, LevelUpEntry, OriginPick } from '@/types/game-systems/fifthEdition';
import type { BackgroundRow, FeatRow, SpeciesRow } from '@/types/characterOptions';
import type { HeldEntries } from '@/types/dmOnly';
import type { ItemSummary } from '@/types/items';
import {
  customPlaces, originValues,
  ABILITIES, asiLevels, emptyBuilderState, featBonus, flexibleValues, previewBuild, speciesNumbers, spellbookSize, startingItems, weaponPickKey, weaponSlots, withClassFields, withWornGear,
  type BuilderFeat, type BuilderItem, type BuilderState, type Improvement, type Lesson,
} from '@/utils/characterBuilder';
import { withPicks, type FeaturePicks } from '@/utils/featureChoices';
import { readFeatureEntries, type FeatureEntry } from '@/utils/featureEntries';
import { hitDiceMaximum } from '@/utils/hitDice';
import {
  ASI_FEATURE, applyLevelUp, averageHitDie, learnOffers, levelChanges, offerFromList, prepareLevelUpWithOffers, proposeClassSplit, undoLastLevelUp, withSubclassCasting,
  type Ability, type AlwaysSpellSource, type LevelUpChoices, type LibraryClass, type LibrarySubclass,
} from '@/utils/levelUp';
import { appliedItem, libraryChanged, linkedItem } from '@/utils/libraryRows';
import { nameKey, pickedRow, sameName } from '@/utils/onePerName';
import { classFeatId, lessonId, originId, readPicks } from '@/utils/originPicks';
import { flattenProficiencyGroups, listEntry, readProficiencyGroups, type ProficiencyGroups } from '@/utils/proficiencies';
import { SRD_LANGUAGES, type GrantOffer } from '@/utils/profGrants';
import { baseFeatureName, mappingKeyParts, readChoicePicks, readFeatureOrigin, sheetChoices, mappingName, type ChoiceStep, type ChoiceView, type FeatureOrigin, type MappingRow } from '@/utils/rules/effects';
import { ABILITY_LABELS, FIFTH_EDITION_SKILLS, abilityModifier, fifthEditionArmorClassBreakdown, highestSpellLevelFor, slotEditionOf, srdArmorByName } from '@/utils/rules/fifthEdition';
import { CUSTOM_ORIGIN, bonusSum, isCustomOrigin, type ScoreBonus, type ScorePartsField } from '@/utils/rules/scoreParts';
import { castingClasses, isSpellOfClass } from '@/utils/rules/spellAbility';
import { rowWeaponStats, srdWeaponByName } from '@/utils/rules/effects/attacks';
import { attacksWithoutRow } from '@/utils/rules/itemUse';
import { equal, rowKey } from '@/utils/rules/sheetChanges';
import { withStoredTotals } from '@/utils/rules/storedTotals';
import { hitDieOf, storedBackground, storedSpecies, withSlots } from '@/utils/sheetDefaults';
import { settleDerivedStats } from '@/utils/sheetMechanics';
import { gearRows } from '@/utils/startingGear';

type Sheet = FifthEditionCharacterData;
const itemNames = (library: ChangeLibrary) => library.items?.map((i) => i.name);

/** The library as the campaign lists it. The rows of the new choice are to be the whole ones (with their texts), as for the creator. */
export interface ChangeLibrary {
  species: readonly SpeciesRow[];
  backgrounds: readonly BackgroundRow[];
  feats?: readonly FeatRow[];
  classes: readonly LibraryClass[];
  subclasses?: readonly LibrarySubclass[];
  mappings?: readonly MappingRow[];
  /** For whose a spell without a class is, and for the rows a domain or oath gives. */
  spells?: readonly AlwaysSpellSource[];
  /** The campaign's items: counted starting gear is named by them, and a row that differs from its item is the person's own. */
  items?: readonly ItemSummary[];
  edition?: string;
}

/**
 * What changes. `state` is the creator's: the new choice itself (`species`, `background`, or `cls` with its `subclass`; the
 * class's level is the sheet's) and the picks made for it so far. A pick left out keeps what stands for what does not change,
 * and is open for the new one. The same class with another subclass is a change of the subclass alone, and the same species
 * with another subspecies one of that.
 */
export interface OriginChange {
  what: 'species' | 'background' | 'class';
  /** The class that goes, for a character of several; the first where absent. */
  of?: string;
  state: Partial<BuilderState>;
  /** Leaves the starting gear alone: none goes and none comes. */
  keepGear?: boolean;
}

export type ChangedKind = 'feature' | 'feat' | 'ownText' | 'skill' | 'expertise' | 'save' | 'attack' | 'armor' | 'weapons' | 'tools' | 'languages' | 'spell' | 'item' | 'score' | 'choice'
  | 'hitPoints' | 'hitDie' | 'hitPointRoll' | 'armorClass' | 'speed' | 'darkvision' | 'slots';

/** One line of what a change does. */
export interface ChangedRow {
  group: 'taken' | 'added' | 'changed' | 'kept';
  what: ChangedKind;
  name: string;
  /** For a figure: what it was and becomes. */
  from?: number;
  to?: number;
  /**
   * Why it stays: the person's own; given by both, so that nobody can tell whose it is (`unsure`); an improvement both classes
   * have at that level (`carried`); what the old and the new one both give by themselves (`both`). On a score taken from a
   * sheet that does not say what it is made of: `assumed`.
   */
  why?: 'own' | 'unsure' | 'carried' | 'both' | 'assumed';
}

/** A choice still to make (or made, `left` 0), with the field of the creator's state its picks go in. */
export type OpenChoice = { left: number } & (
  | { kind: 'skills'; field: 'classSkills' | 'speciesSkills' | 'backgroundSkills'; count: number; from: string[]; chosen: string[] }
  | { kind: 'languages'; field: 'languages'; count: number; from: string[]; chosen: string[] }
  | { kind: 'grant'; field: 'grantPicks'; offer: GrantOffer }
  /** The species' free bonuses, or with a Custom origin all it has; no values where its bonuses are fixed and could be moved. */
  | { kind: 'abilities'; field: 'speciesChoices' | 'customOrigin'; values: number[]; chosen: Ability[] }
  | { kind: 'feats'; field: 'speciesFeats'; count: number; chosen: string[] }
  | { kind: 'subclass'; field: 'cls'; title: string; options: string[] }
  | { kind: 'improvement'; field: 'improvements'; level: number }
  | { kind: 'spells'; field: 'spells'; cantrips: { count: number; chosen: number }; spells: { count: number; chosen: number } }
  | { kind: 'lesson'; field: 'lessons'; lesson: Lesson }
  | { kind: 'feature'; field: 'choicePicks'; choice: ChoiceView }
  | { kind: 'gear'; field: 'equipmentChoices'; line: number; options: string[]; chosen: number });

export interface PlannedChange {
  /** The new sheet, to be saved whole. Its levels on record are written as it is first read: a screen that only shows `rows` and `open` does not wait for them. */
  readonly sheet: Sheet;
  /** The new sheet with its levels on record as they were, there at once: for a picker that asks what the character has. */
  preview: Sheet;
  rows: ChangedRow[];
  open: OpenChoice[];
  /** The creator's state the new sheet was made from: a screen shows it in the creator's steps and hands back what it changed. */
  state: BuilderState;
  /** Picks of a feature's choice that do not fit, in words (featureChoices.ts). */
  leftOut: string[];
}

/** A change that cannot be made, in a sentence for the person. */
export class OriginChangeError extends Error {
  constructor(message: string) { super(message); this.name = 'OriginChangeError'; }
}

// ── Reading the sheet ──

/** A class of the sheet with its rows; `known` false for one the library lacks, whose row is then an empty one. */
interface BuiltClass {
  name: string;
  level: number;
  subclass?: string;
  row: LibraryClass;
  sub?: LibrarySubclass;
  known: boolean;
  spells: NonNullable<LevelUpChoices['spells']>;
  improvements: Record<number, Improvement>;
  optionalFeatures: string[];
}
/** The character as the creator would have it: species, background and the first class in `state`, every class in `classes`. */
interface Built { state: BuilderState; classes: BuiltClass[] }

interface Unsure { kind: 'skill' | 'expertise' | 'languages' | 'tools' | 'other'; of: 'species' | 'class' | 'background'; owner: string; names: string[] }

const lower = (s: unknown) => (typeof s === 'string' ? s.trim().toLowerCase() : '');
const rows = <T>(list: readonly T[] | undefined) => (list ?? []) as T[];
const count = <T>(list: readonly T[], of: T) => list.filter((x) => x === of).length;
const SKILLS = FIFTH_EDITION_SKILLS.map((s) => ({ key: s.key as keyof FifthEditionSkills, label: s.label }));
const BOXES = ['armor', 'weapons', 'tools', 'languages'] as const;
/** The text of a box as its entries. */
const entriesOf = (text: string) => text.split(',').map(listEntry).filter(Boolean);
const boxesOf = (sheet: Sheet) => { const groups = readProficiencyGroups(sheet); return Object.fromEntries(BOXES.map((b) => [b, entriesOf(groups[b])])) as Record<keyof ProficiencyGroups, string[]>; };
const rank = (row: { proficient?: boolean; expertise?: boolean } | undefined) => (row?.expertise ? 2 : row?.proficient ? 1 : 0);

/** A class the library does not know: levels that give nothing but their hit die. */
const emptyClass = (name: string, hitDie: number): LibraryClass => ({
  name, source: 'custom', progression: { hitDie, savingThrows: [], casterKind: 'none', subclassLevel: 20, levels: Array.from({ length: 20 }, () => ({ features: [] })) },
});

const classRow = (library: ChangeLibrary, choice: { name: string; id?: string; source?: string }): LibraryClass | undefined => {
  const row = pickedRow(library.classes as unknown as ReadonlyArray<LibraryClass & { id: string }>, choice);
  return row && withClassFields({ description: null, ...row });
};
const subRow = (library: ChangeLibrary, className: string, name: string | undefined, source?: string): LibrarySubclass | undefined => (name
  ? pickedRow(rows(library.subclasses).filter((s) => !s.className || sameName(s.className, className)) as unknown as Array<LibrarySubclass & { id: string }>, { name, source })
  : undefined);

/** The sheet's classes with their levels; none where they do not add up to its level. */
function splitOf(sheet: Sheet, library: ChangeLibrary): FifthEditionClassLevel[] {
  const split = proposeClassSplit(sheet, [...library.classes]);
  return split.complete ? split.classes : [];
}

/** The species the sheet names. Its text runs species and subspecies together; older ones were typed "Elf (High Elf)" too. */
function speciesOf(sheet: Sheet, library: ChangeLibrary): BuilderState['species'] {
  const race = sheet.race?.trim();
  if (!race) return null;
  const recorded = sheet.originPicks?.find((p) => /^species:.*:origin$/.test(p.id) && sameName(p.names[1] ?? p.names[0], race))?.names;
  if (recorded) {
    const found = storedSpecies({ ...sheet, race: recorded[0] }, library.species);
    return { ...found!, ...(recorded[1] && { subspecies: recorded[1] }) };
  }
  const parts = /^(.+?)\s*(?:\(|,|\/|-\s)\s*(.+?)\)?$/.exec(race);
  const spellings = [race, ...(parts ? [parts[2], `${parts[2]} ${parts[1]}`, parts[1], `${parts[1]} ${parts[2]}`] : [])];
  return spellings.map((text) => storedSpecies({ ...sheet, race: text }, library.species)).find((s) => s?.id) ?? { name: race };
}

const gearName = (text: string): { name: string; quantity: number } => {
  const [, quantity, name] = /^(\d+) (.+)$/.exec(text) ?? [];
  return name ? { name, quantity: Number(quantity) } : { name: text, quantity: 1 };
};

/** The class's starting gear the sheet has: for each line the option it holds all of. Weapons of one's own choice cannot be told. */
function guessedLines(lines: readonly (readonly string[])[], held: readonly string[], items: readonly string[] | undefined): number[] {
  return lines.map((options) => Math.max(-1, options.findIndex((o) => {
    const named = gearRows(o, items).filter((r) => !r.pick);
    return named.length > 0 && named.every((r) => held.some((h) => sameName(h, r.name)));
  })));
}

/** An inventory row as the creator holds an added item. */
const asPicked = (row: FifthEditionInventoryItem): BuilderItem => {
  const { name, libraryItemId, kind, subtype, damage, properties, bonus, armor } = row;
  return JSON.parse(JSON.stringify({ name, quantity: 1, libraryItemId, kind, subtype, damage, properties, bonus, armor })) as BuilderItem;
};

const feat = (name: string, library: ChangeLibrary): BuilderFeat => { const row = library.feats?.find((f) => sameName(f.name, name)); return { name, ...(row && { id: row.id, source: row.source }) }; };

/** What each improvement of a class went to, as far as the sheet says it; a level it knows nothing of is left out. */
function improvementsOf(sheet: Sheet, className: string, level: number, library: ChangeLibrary): Record<number, Improvement> {
  const out: Record<number, Improvement> = {};
  for (let n = 1; n <= level; n++) {
    const entry = sheet.levelUps?.find((e) => sameName(e.className, className) && e.classLevel === n);
    const named = readPicks(sheet, classFeatId(className, n))?.[0] ?? (typeof entry?.choices?.feat === 'string' ? entry.choices.feat : undefined);
    if (named) { out[n] = { mode: 'feat', abilities: [], feat: feat(named, library) }; continue; }
    const raised = ABILITIES.flatMap((a) => rows(sheet.scoreParts?.[a]?.bonuses).filter((b) => b.kind === 'improvement' && sameName(b.source, `${className} ${n}`)).map((b) => ({ a, amount: b.standard ?? b.amount })));
    if (raised.length > 1) out[n] = { mode: 'two', abilities: raised.map((r) => r.a), feat: null };
    else if (raised.length) out[n] = { mode: raised[0].amount > 1 ? 'one' : 'two', abilities: [raised[0].a, ''], feat: null };
  }
  return out;
}

/** The steps that make the sheet's picks of a feature's choice again. */
function choiceSteps(sheet: Sheet): FeaturePicks {
  const out: FeaturePicks = {};
  for (const pick of readChoicePicks(sheet.choices)) {
    const steps: ChoiceStep[] = [{ action: 'pick', feature: pick.feature, option: pick.option, ...(pick.detail && { detail: pick.detail }) }];
    for (const name of pick.spells ?? []) {
      const row = sheet.spellcasting?.spells?.find((s) => sameName(s.name, name) && s.fromChoice?.feature === pick.feature);
      if (row) steps.push({ action: 'learn', feature: pick.feature, option: pick.option, spell: { name: row.name, level: row.level, ritual: row.ritual, concentration: row.concentration, ...(row.librarySpellId && { librarySpellId: row.librarySpellId }) } });
    }
    out[pick.feature] = [...(out[pick.feature] ?? []), ...steps];
  }
  return out;
}

/** Whether the sheet's record says what was picked of this origin. */
const onRecord = (sheet: Sheet, kind: 'species' | 'class' | 'background', owner: string | undefined) => !!owner && !!readPicks(sheet, originId(kind, owner, 'origin'));

/**
 * The bonuses placed by "Custom origin" in place of the species' (2024: the background's), which no species takes along. Before they
 * had a name of their own they stood as the species': told by being none its row gives.
 */
function customOf(sheet: Sheet, species: BuilderState['species'], library: ChangeLibrary): BuilderState['customOrigin'] {
  const sums = (is: (b: ScoreBonus) => boolean) => ABILITIES.flatMap((a) => { const own = rows(sheet.scoreParts?.[a]?.bonuses).filter(is); return own.length ? [[a, own.reduce((sum, b) => sum + (b.standard ?? b.amount), 0)] as const] : []; });
  const named = sums(isCustomOrigin);
  if (named.length) return Object.fromEntries(named);
  // A sheet with a record has the name where it is due; bonuses of another species are that one's, its name typed over since.
  const ofSpecies = (b: ScoreBonus) => [species?.name, species?.subspecies, sheet.race].some((n) => sameName(n, b.source));
  if (rows(sheet.originPicks).some((p) => /^species:.*:origin$/.test(p.id)) || ABILITIES.some((a) => sheet.scoreParts?.[a]?.bonuses.some((b) => b.kind === 'race' && !ofSpecies(b)))) return null;
  const row = pickedRow(library.species, species);
  const held = Object.fromEntries(sums((b) => b.kind === 'race')) as Partial<Record<Ability, number>>;
  if (!row || !Object.keys(held).length) return null;
  const numbers = speciesNumbers(row, species?.subspecies);
  const over = ABILITIES.map((a) => (held[a] ?? 0) - numbers.abilityBonuses.filter((b) => b.ability === a).reduce((sum, b) => sum + b.value, 0)).filter((n) => n !== 0);
  const free = numbers.flexibleAbilities ? over.length <= 3 && over.every((n) => n === 1 || (n === 2 && over.length <= 2)) : over.length <= (numbers.abilityChoices ?? 0) && over.every((n) => n === 1);
  return free ? null : held;
}
/** Whether those stand under the species' name still. */
const customUnsaid = (sheet: Sheet, built: Built) => !!built.state.customOrigin && !ABILITIES.some((a) => sheet.scoreParts?.[a]?.bonuses.some(isCustomOrigin));

/** The character as the sheet and its record say it, and what they leave unsaid. */
function readBuilt(sheet: Sheet, library: ChangeLibrary): { built: Built; unsure: Unsure[] } {
  const species = speciesOf(sheet, library);
  const background = storedBackground(sheet, library.backgrounds);
  const numbers = speciesNumbers(pickedRow(library.species, species), species?.subspecies);
  const split = splitOf(sheet, library);
  // Without classes that add up the level is counted on nothing, so that what grows with it still does.
  const held = split.length ? split : [{ name: 'Class', level: Math.max(1, Math.min(20, sheet.level || 1)) }];
  const spells = rows(sheet.spellcasting?.spells);
  const entries = readFeatureEntries(sheet.featuresAndTraits);
  const classes = held.map((c): BuiltClass => {
    const row = classRow(library, c);
    const own = entries.find((f) => f.origin?.kind === 'subclass' && sameName(f.origin.owner, c.subclass) && f.origin.source);
    return {
      name: c.name, level: c.level, ...(c.subclass && { subclass: c.subclass }), known: !!row,
      row: row ?? emptyClass(c.name, hitDieOf(sheet, c.name, {}) ?? 8), sub: subRow(library, c.name, c.subclass, own?.origin?.source),
      spells: spells.filter((s) => sameName(s.class, c.name) && !s.alwaysPrepared).map((s) => ({ ...s, ...(s.librarySpellId && { librarySpellId: s.librarySpellId }) })),
      improvements: improvementsOf(sheet, c.name, c.level, library),
      optionalFeatures: rows(row?.progression.optionalFeatures).map((f) => f.name).filter((n) => entries.some((f) => f.origin?.kind === 'class' && sameName(f.origin.owner, c.name) && baseFeatureName(f.name) === baseFeatureName(n))),
    };
  });
  const first = classes[0];
  const pick = (kind: 'species' | 'class' | 'background', owner: string | undefined, part: Parameters<typeof originId>[2]) => (owner ? readPicks(sheet, originId(kind, owner, part)) ?? [] : []);
  const padded = (names: string[], n: number) => Array.from({ length: Math.max(n, names.length) }, (_, i) => names[i] ?? '');
  const fixed = (a: Ability) => numbers.abilityBonuses.filter((b) => b.ability === a).reduce((sum, b) => sum + b.value, 0);
  const customOrigin = customOf(sheet, species, library);
  const placed = customOrigin ? [] : ABILITIES.map((a) => ({ a, by: bonusSum(rows(sheet.scoreParts?.[a]?.bonuses).filter((b) => b.kind === 'race')) - fixed(a) })).filter((p) => p.by > 0).sort((x, y) => y.by - x.by);

  // Gear: on record by name, else the lines' options the sheet holds.
  const lines = first.row.progression.startingEquipment ?? [];
  const recorded = onRecord(sheet, 'class', first.name) ? pick('class', first.name, 'gear').map(gearName) : undefined;
  const chosen = guessedLines(lines, recorded?.map((g) => g.name) ?? rows(sheet.inventory).map((i) => i.name), itemNames(library));
  // An option of weapons alone holds no name to go by: the one left where the others are not held.
  const equipmentChoices = chosen.map((c, i) => (c >= 0 ? c : Math.max(0, lines[i].findIndex((o) => gearRows(o, itemNames(library)).some((r) => r.pick)))));
  const left = rows(recorded).flatMap((g) => Array.from({ length: g.quantity }, () => g.name));
  for (const [i, options] of lines.entries()) for (const r of gearRows(options[equipmentChoices[i]] ?? '', itemNames(library))) {
    for (let n = 0; !r.pick && n < r.quantity; n++) { const at = left.findIndex((x) => sameName(x, r.name)); if (at >= 0) left.splice(at, 1); }
  }
  const weaponPicks: BuilderState['weaponPicks'] = {};
  for (const slot of weaponSlots(lines, equipmentChoices)) {
    const name = left.shift();
    if (!name) break;
    const row = sheet.inventory?.find((r) => sameName(r.name, name));
    if (!/^(simple|martial)\b.* weapon$/i.test(name)) (weaponPicks[slot.key] ??= [])[slot.n] = row ? asPicked(row) : { name, quantity: 1 };
  }

  const lessons: NonNullable<BuilderState['lessons']> = {};
  const state: BuilderState = {
    ...emptyBuilderState(), species, background, customOrigin,
    cls: split.length ? { name: first.name, level: first.level, hitDie: first.row.progression.hitDie, ...(first.subclass && { subclass: first.subclass }) } : null,
    speciesChoices: numbers.flexibleAbilities || numbers.abilityChoices ? placed.map((p) => p.a) : [],
    ...(numbers.flexibleAbilities && placed.length === 3 && { flexibleSplit: 'three' as const }),
    classSkills: pick('class', first.name, 'skills'), speciesSkills: pick('species', species?.name, 'skills'), backgroundSkills: pick('background', background?.name, 'skills'),
    speciesFeats: pick('species', species?.name, 'feats').map((n) => feat(n, library)),
    languages: [...padded(pick('species', species?.name, 'languages'), numbers.languageChoices ?? 0), ...pick('background', background?.name, 'languages')],
    grantPicks: Object.fromEntries(rows(sheet.originPicks).filter((p) => /#\d+\/|^twice:/.test(p.id)).map((p) => [p.id, p.names])),
    choicePicks: choiceSteps(sheet), optionalFeatures: first.optionalFeatures,
    improvements: first.improvements, spells: first.spells.map(({ name, level, ritual, concentration, librarySpellId, description }) => ({ name, level, ritual, concentration, ...(librarySpellId && { librarySpellId }), ...(description && { description }) })),
    equipmentChoices, weaponPicks, lessons,
  };
  const built: Built = { state, classes };
  const plain = reference(built, library, sheet);

  // ── What no record says, told from what the sheet holds ──
  interface Source { kind: Unsure['kind']; of: Unsure['of']; owner: string; count: number; from?: readonly string[]; expertise?: boolean; set: (names: string[]) => void }
  const sources: Source[] = [];
  const add = (source: Source | undefined) => { if (source && source.count > 0) sources.push(source); };
  const unknownClass = split.length > 0 && !onRecord(sheet, 'class', first.name);
  const skillPick = first.row.progression.skillChoices;
  if (unknownClass && skillPick) add({ kind: 'skill', of: 'class', owner: first.name, count: skillPick.count, from: skillPick.from.length ? skillPick.from : undefined, set: (n) => { state.classSkills = n; } });
  if (species && !onRecord(sheet, 'species', species.name)) {
    add({ kind: 'skill', of: 'species', owner: species.name, count: numbers.skillChoices ?? 0, from: numbers.skillsFrom, set: (n) => { state.speciesSkills = n; } });
    add({ kind: 'languages', of: 'species', owner: species.name, count: numbers.languageChoices ?? 0, set: (n) => { state.languages = [...padded(n, numbers.languageChoices ?? 0), ...state.languages.slice(numbers.languageChoices ?? 0)]; } });
  }
  const backgroundData = pickedRow(library.backgrounds, background)?.data;
  if (background && backgroundData && !onRecord(sheet, 'background', background.name)) {
    add({ kind: 'skill', of: 'background', owner: background.name, count: backgroundData.skillChoices?.count ?? 0, from: backgroundData.skillChoices?.from, set: (n) => { state.backgroundSkills = n; } });
    add({ kind: 'languages', of: 'background', owner: background.name, count: backgroundData.languageChoices ?? 0, set: (n) => { state.languages = [...state.languages.slice(0, numbers.languageChoices ?? 0), ...n]; } });
  }
  for (const offer of plain.offers) {
    if (offer.chosen.length || readPicks(sheet, offer.id)) continue;
    const [kind, owner] = offer.id.split(':');
    const of = kind === 'species' || kind === 'background' ? kind : 'class';
    const what = offer.expertise ? 'expertise' : offer.what === 'skill' ? 'skill' : offer.what === 'language' ? 'languages' : offer.what === 'tool' ? 'tools' : undefined;
    // What may be doubled is read before the picks were known.
    if (what) add({ kind: what, of, owner, count: offer.count, from: offer.expertise || offer.what === 'language' ? undefined : offer.from, set: (n) => { state.grantPicks = { ...state.grantPicks, [offer.id]: n }; } });
  }
  const [mine, given] = [boxesOf(sheet), boxesOf(plain.sheet)];
  const extra = (kind: Unsure['kind']): string[] => {
    if (kind === 'skill' || kind === 'expertise') { const at = kind === 'skill' ? 1 : 2; return SKILLS.filter((s) => rank(sheet.skills?.[s.key]) >= at && rank(plain.sheet.skills?.[s.key]) < at).map((s) => s.label); }
    const box = kind === 'languages' ? 'languages' : 'tools';
    return mine[box].filter((n) => !given[box].some((g) => sameName(g, n)));
  };
  const unsure: Unsure[] = [];
  for (const kind of ['skill', 'expertise', 'languages', 'tools'] as const) {
    const asked = sources.filter((s) => s.kind === kind);
    const open = asked.length ? extra(kind) : [];
    for (const source of asked) {
      const fits = (s: Source, name: string) => !s.from || s.from.some((f) => sameName(f, name));
      const could = open.filter((name) => fits(source, name));
      const alone = could.filter((name) => asked.every((s) => s === source || !fits(s, name)));
      // Its own where no other origin explains them and they are no more than it gives; all it gives found so, the rest is not its.
      const sure = alone.length <= source.count ? alone : [];
      if (sure.length) source.set(sure);
      const rest = sure.length === source.count ? [] : could.filter((name) => !sure.includes(name));
      if (rest.length) unsure.push({ kind, of: source.of, owner: source.owner, names: rest });
    }
  }
  // A spell on record for one lesson is no other's, and a species on record says itself that nothing was picked.
  const taught = rows(sheet.originPicks).filter((p) => p.id.startsWith('lesson:')).flatMap((p) => p.names);
  for (const lesson of plain.lessons) {
    const known = readPicks(sheet, lessonId(lesson.key));
    const fits = (s: FifthEditionSpell) => !s.fromChoice && s.level <= (lesson.pick?.level ?? 0) && !lesson.cantrips?.some((n) => sameName(n, s.name))
      && (known ? known.some((n) => sameName(n, s.name)) : !s.class && !!lesson.ability && s.ability === lesson.ability && !taught.some((n) => sameName(n, s.name)) && !(lesson.from === 'species' && onRecord(sheet, 'species', species?.name)));
    const found = lesson.pick ? spells.filter(fits) : [];
    if (found.length && found.length <= lesson.pick!.count) lessons[lesson.key] = { ...(lesson.pick!.list && { list: lesson.pick!.list }), spells: found.map((s) => ({ name: s.name, level: s.level, ritual: s.ritual, concentration: s.concentration, ...(s.librarySpellId && { librarySpellId: s.librarySpellId }) })) };
  }
  return { built, unsure };
}

/** The creator's state as the sheet says it, with the picks that are on record or can be told: where a screen starts, and what brings back an origin given up. */
export function storedState(sheet: Sheet, library: ChangeLibrary, of?: string): BuilderState {
  const { built } = readBuilt(sheet, library);
  const at = of ? built.classes.findIndex((c) => sameName(c.name, of)) : 0;
  const c = built.classes[at];
  return at <= 0 || !built.state.cls ? built.state : { ...built.state, cls: { name: c.name, level: c.level, hitDie: c.row.progression.hitDie, ...(c.subclass && { subclass: c.subclass }) }, improvements: c.improvements, optionalFeatures: c.optionalFeatures, spells: c.spells };
}

// ── What the origins give, built by the creator ──

interface Reference { sheet: Sheet; offers: GrantOffer[]; lessons: Lesson[] }

/** The characters built for a library, by what they were built of: a screen plans again at every pick, and most of it stays the same. */
const builds = new WeakMap<ChangeLibrary, Map<string, Reference>>();

function buildOnce(built: Built, library: ChangeLibrary, base: Record<Ability, number>): Reference {
  const { choicePicks: _picks, ...state } = built.state;
  const key = JSON.stringify([base, state, built.classes.map(({ row, sub, ...c }) => [row.source, sub?.source, c])]);
  const known = builds.get(library) ?? new Map<string, Reference>();
  builds.set(library, known);
  const made = known.get(key) ?? buildCharacterOf(built, library, base);
  if (known.size > 200) known.clear();
  known.set(key, made);
  return made;
}

function buildCharacterOf({ state, classes }: Built, library: ChangeLibrary, base: Record<Ability, number>): Reference {
  const all = [...classes.map((c) => c.row), ...library.classes.filter((l) => !classes.some((c) => sameName(c.name, l.name)))];
  const subs = classes.flatMap((c) => (c.sub ? [{ ...c.sub, name: c.subclass!, className: c.name }] : []));
  const [first, ...others] = classes;
  const shared = { library: all, edition: library.edition, mappings: rows(library.mappings), spellLibrary: rows(library.spells), optionalFeaturesOn: true };
  const made = previewBuild({
    ...state, base, customOrigin: state.customOrigin, abilityExtras: [], extraFeats: [], extras: [], items: [], choicePicks: {},
    cls: { name: first.name, level: first.level, hitDie: first.row.progression.hitDie, ...(first.subclass && { subclass: first.subclass }) },
    improvements: first.improvements, spells: first.spells, optionalFeatures: first.optionalFeatures,
  }, {
    ...shared, species: pickedRow(library.species, state.species), background: pickedRow(library.backgrounds, state.background), cls: first.row, subclass: first.sub && { ...first.sub, name: first.subclass! },
    feats: rows(library.feats), items: itemNames(library),
  });
  if (!made.sheet) throw new OriginChangeError('The library has no complete row for this choice, so nothing can be worked out from it.');
  let { sheet } = made;
  const offers = [...made.offers];
  const lessons = [...made.lessons];
  for (const c of others) {
    for (let n = 1; n <= c.level; n++) {
      const improved = c.improvements[n];
      const [a, b] = improved?.abilities ?? [];
      const choices: LevelUpChoices = {
        ...shared, cls: c.row, hp: 'average', subclasses: subs, grantPicks: state.grantPicks,
        ...(c.sub && n >= c.row.progression.subclassLevel && { subclass: { ...c.sub, name: c.subclass! } }),
        ...(improved?.mode === 'one' && a && { asi: { [a]: 2 } }), ...(improved?.mode === 'two' && a && b && { asi: { [a]: 1, [b]: 1 } }),
        ...(improved?.mode === 'feat' && improved.feat && { feat: { ...improved.feat, asi: featRaise(improved.feat, library) } }),
        ...(c.optionalFeatures.length && { optionalFeatures: c.optionalFeatures }),
      };
      const learned = learnOffers(sheet, choices).map((o): Lesson => {
        const key = `${c.name}:${o.feature}`;
        const times = lessons.filter((l) => l.key === key || l.key.startsWith(`${key}:`)).length;
        const own = times ? `${key}:${times + 1}` : key;
        return { ...offerFromList(o, state.lessons?.[own]?.list, false), key: own, owner: c.name, from: 'class' };
      });
      lessons.push(...learned);
      const spells = [...(n === c.level ? c.spells : []), ...learned.flatMap((l) => (l.pick ? (state.lessons?.[l.key]?.spells ?? []).slice(0, l.pick.count) : []))];
      const next = prepareLevelUpWithOffers(sheet, { ...choices, ...(spells.length && { spells }) });
      offers.push(...next.offers);
      sheet = applyLevelUp(sheet, next.entry);
    }
  }
  const { levelUps: _levels, ...rest } = sheet;
  return { sheet: rest, offers, lessons };
}

function featRaise(chosen: BuilderFeat, library: ChangeLibrary): Partial<Record<Ability, number>> | undefined {
  const bonus = library.feats?.find((f) => sameName(f.name, chosen.name))?.data.abilityBonus;
  const ability = bonus && (bonus.from.length === 1 ? bonus.from[0] : bonus.from.find((a) => a === chosen.ability));
  return ability && { [ability]: bonus!.value };
}

const totalsOf = (sheet: Pick<Sheet, 'stats'>) => Object.fromEntries(ABILITIES.map((a) => [a, sheet.stats?.[a]?.score ?? 10])) as Record<Ability, number>;

/** What the origins give a character whose scores are those of `to`: the base is moved until the bonuses lead there. */
function reference(built: Built, library: ChangeLibrary, to: Pick<Sheet, 'stats'>, from: Pick<Sheet, 'stats'> = to): Reference {
  const want = totalsOf(to);
  let base = totalsOf(from);
  let made = buildOnce(built, library, base);
  for (let i = 0; i < 2 && ABILITIES.some((a) => made.sheet.stats[a].score !== want[a]); i++) {
    base = Object.fromEntries(ABILITIES.map((a) => [a, base[a] + want[a] - made.sheet.stats[a].score])) as Record<Ability, number>;
    made = buildOnce(built, library, base);
  }
  return made;
}

// ── The change ──

/** What goes and what comes, by name, once for the whole plan. */
interface Scope {
  what: OriginChange['what'];
  /** The class's place among the classes. */
  at: number;
  /** The old and the new name, and those of the part below it; `whole` false where only that part changes. */
  old: { name: string; sub?: string };
  now: { name: string; sub?: string };
  whole: boolean;
  /** Improvements both classes have at a level: they stay. */
  carried: ReadonlySet<number>;
  /** The feats the old one gave, and those the new one gives: what they let pick goes and comes with them. */
  feats: { old: readonly string[]; now: readonly string[] };
}

const KINDS: Record<OriginChange['what'], readonly string[]> = { species: ['species'], background: ['background'], class: ['class', 'subclass'] };

/** Whether an origin is the part that goes (`old`) or comes (`now`). */
const isOf = (scope: Scope, side: 'old' | 'now', kind: string, owner: string | undefined): boolean => {
  const { name, sub } = scope[side];
  if (kind === 'feat') return scope.feats[side].some((f) => sameName(f, owner));
  if (!KINDS[scope.what].includes(kind)) return false;
  if (kind === 'subclass') return sameName(owner, sub);
  return (scope.whole && sameName(owner, name)) || (scope.what === 'species' && sameName(owner, sub));
};
/** The same for a key that begins with both ("class:rogue:expertise"), and a lesson's ("lesson:high elf:cantrip"). */
function keyIsOf(scope: Scope, side: 'old' | 'now', key: string): boolean {
  const lesson = /^lesson:([^:]*):/.exec(key);
  if (lesson) return [...KINDS[scope.what], 'feat'].some((kind) => isOf(scope, side, kind, lesson[1]));
  // Gained twice from two places: neither's alone. Whether it still is, the two characters say (twiceOffers).
  if (key.startsWith('twice:')) return false;
  const { kind, owner } = mappingKeyParts(key);
  return isOf(scope, side, kind, owner);
}

/** The offers of another skill or tool for one held twice that stand only in `a`. */
const twiceOffers = (a: Reference, b: Reference) => a.offers.filter((o) => o.instead && !b.offers.some((x) => x.id === o.id));

const originOf = (entry: unknown): FeatureOrigin | undefined => (entry && typeof entry === 'object' ? readFeatureOrigin((entry as { origin?: unknown }).origin) : undefined);
const nameOf = (entry: string | { name: string }) => (typeof entry === 'string' ? entry : entry.name);
const keyOf = (entry: string | FeatureEntry) => { const o = originOf(entry); return `${o?.kind}:${lower(o?.owner)}:${baseFeatureName(nameOf(entry))}`; };

/** The features of the sheet with those of `was` that `now` lacks taken out, and the other way round, the new ones in the old ones' place. */
function changedFeatures(sheet: Sheet, was: Sheet, now: Sheet, scope: Scope): Sheet['featuresAndTraits'] {
  const [held, old, next] = [rows(sheet.featuresAndTraits), rows(was.featuresAndTraits), rows(now.featuresAndTraits)];
  const [oldKeys, nextKeys] = [old.map(keyOf), next.map(keyOf)];
  const goes = old.filter((_, i) => !nextKeys.includes(oldKeys[i]));
  const goesKeys = goes.map(keyOf);
  const gone = new Set<number>();
  held.forEach((entry, i) => {
    const origin = originOf(entry);
    // Of a feat taken twice only the one this origin gave.
    if (origin?.kind === 'feat' && count(held.filter((_, j) => gone.has(j)).map(keyOf), keyOf(entry)) >= count(goesKeys, keyOf(entry))) return;
    if (origin && !nextKeys.includes(keyOf(entry)) && (goesKeys.includes(keyOf(entry)) || isOf(scope, 'old', origin.kind, origin.owner))) gone.add(i);
  });
  // A sheet that does not say where its features come from: by name, unless the new character has one of that name too.
  for (const entry of goes) {
    const base = baseFeatureName(nameOf(entry));
    if ([...gone].some((i) => keyOf(held[i]) === keyOf(entry))) continue;
    const named = held.flatMap((h, i) => (!gone.has(i) && !originOf(h) && (baseFeatureName(nameOf(h)) === base || baseFeatureName(nameOf(h)).startsWith(`${base}:`)) ? [i] : []));
    const stay = next.filter((n) => baseFeatureName(nameOf(n)) === base).length - held.filter((h) => originOf(h) && baseFeatureName(nameOf(h)) === base && !goesKeys.includes(keyOf(h))).length;
    for (const i of named.slice(Math.max(0, stay))) gone.add(i);
  }
  const have = held.filter((_, i) => !gone.has(i)).map(keyOf);
  const comes = next.filter((entry, i) => count(nextKeys.slice(0, i + 1), nextKeys[i]) > count(oldKeys, nextKeys[i]) && !(count(oldKeys, nextKeys[i]) === 0 && have.includes(keyOf(entry))));
  // A count of uses that follows a score the change moved.
  const recounted = held.map((entry) => {
    const at = typeof entry === 'object' && entry.uses ? oldKeys.indexOf(keyOf(entry)) : -1;
    const [before, after] = [old[at], next[nextKeys.indexOf(keyOf(entry))]].map((e) => (typeof e === 'object' ? e.uses : undefined));
    const uses = typeof entry === 'object' ? entry.uses : undefined;
    return before && after && uses && before.max !== after.max && uses.max === before.max ? { ...(entry as FeatureEntry), uses: { ...uses, max: after.max, used: Math.min(uses.used, after.max) } } : entry;
  });
  // A subspecies' traits beside those of its species.
  return placed(recounted, gone, comes, scope.what === 'species' ? held.map((h) => originOf(h)?.kind).lastIndexOf('species') + 1 : 'end');
}

/** A list without the places in `gone`, the new entries where the first of them stood, else at the start, the end or the place given. */
function placed<T>(list: readonly T[], gone: ReadonlySet<number>, comes: readonly T[], otherwise: 'start' | 'end' | number): T[] {
  const first = gone.size ? Math.min(...gone) : otherwise === 'start' ? 0 : otherwise === 'end' ? list.length : otherwise;
  const keep = (from: number, to: number) => list.slice(from, to).filter((_, i) => !gone.has(from + i));
  return [...keep(0, first), ...comes, ...keep(first, list.length)];
}

/** The boxes with the entries of `was` alone taken out and those of `now` alone put in. */
function changedBoxes(sheet: Sheet, was: Sheet, now: Sheet, scope: Scope): Pick<Sheet, 'proficiencies' | 'proficienciesAndLanguages'> {
  const [old, next] = [boxesOf(was), boxesOf(now)];
  const without = (a: string[], b: string[]) => a.filter((x) => !b.some((y) => sameName(x, y)));
  const diff = BOXES.map((box) => ({ box, goes: without(old[box], next[box]), comes: without(next[box], old[box]) }));
  if (diff.every((d) => !d.goes.length && !d.comes.length)) return {};
  const where = (box: string) => (scope.what === 'class' || (scope.what === 'species' && box === 'languages') ? 'start' as const : 'end' as const);
  const change = (list: string[], goes: readonly string[], comes: readonly string[], at: 'start' | 'end') => {
    // An entry may name several ("Longsword, shortsword, and longbow"): what is left of it stays.
    const gone = new Set<number>();
    const cut = list.map((entry, i) => {
      const parts = entriesOf(entry);
      const left = without(parts, [...goes]);
      if (!left.length && parts.length) gone.add(i);
      return left.length === parts.length ? entry : left.join(', ');
    });
    const has = cut.filter((_, i) => !gone.has(i)).flatMap(entriesOf);
    return placed(cut, gone, without([...comes], has), at);
  };
  if ((sheet.proficiencies && !Array.isArray(sheet.proficiencies)) || (now.proficiencies && !Array.isArray(now.proficiencies))) {
    const groups = readProficiencyGroups(sheet);
    for (const { box, goes, comes } of diff) if (goes.length || comes.length) groups[box] = change(entriesOf(groups[box]), goes, comes, where(box)).join(', ');
    const own = sheet.proficiencies && !Array.isArray(sheet.proficiencies) ? sheet.proficiencies : {};
    return { proficiencies: { ...own, ...groups }, proficienciesAndLanguages: flattenProficiencyGroups(groups) };
  }
  // The one list of a character straight from the creator, box after box.
  let list = [...rows(sheet.proficienciesAndLanguages)];
  for (const { box, goes, comes } of diff) {
    const before = BOXES.slice(0, BOXES.indexOf(box)).flatMap((b) => next[b]);
    const at = Math.max(-1, ...list.map((entry, i) => (entriesOf(entry).some((e) => before.some((b) => sameName(b, e))) ? i : -1))) + 1;
    const mine = list.some((entry) => entriesOf(entry).every((e) => goes.some((g) => sameName(g, e))));
    list = mine || where(box) === 'end' ? change(list, goes, comes, 'end') : [...change(list.slice(0, at), goes, [], 'end'), ...change(list.slice(at), goes, comes, 'start')];
  }
  return { proficienciesAndLanguages: list };
}

/** Skills and saves with what only `was` gives taken back and what only `now` gives written; a rank the person gave stays. */
function changedRanks<T extends object>(held: T | undefined, was: T | undefined, now: T | undefined, proficiency: number): { rows: T | undefined; moved: Record<string, number> } {
  const moved: Record<string, number> = {};
  if (!held) return { rows: held, moved };
  const at = (r: T | undefined, key: string) => (r as Record<string, { proficient?: boolean; expertise?: boolean; bonus?: number }> | undefined)?.[key];
  const out = Object.fromEntries(Object.entries(held).map(([key, row]: [string, { proficient?: boolean; expertise?: boolean; bonus?: number }]) => {
    const [mine, old, next] = [rank(row), rank(at(was, key)), rank(at(now, key))];
    const to = next > old ? Math.max(mine, next) : mine === old ? next : mine;
    if (to === mine) return [key, row];
    moved[key] = (to - mine) * proficiency;
    return [key, { ...row, proficient: to > 0, ...('expertise' in row && { expertise: to > 1 }), ...(typeof row.bonus === 'number' && { bonus: row.bonus + moved[key] }) }];
  }));
  return { rows: out as T, moved };
}

/** The sheet's spells without the old origin's, and with the new one's. */
function changedSpells(sheet: Sheet, was: Sheet, now: Sheet, scope: Scope, library: ChangeLibrary): { spells: FifthEditionSpell[]; cantrips: string[] } {
  const held = rows(sheet.spellcasting?.spells);
  const [old, next] = [rows(was.spellcasting?.spells), rows(now.spellcasting?.spells)];
  const same = (a: FifthEditionSpell, b: FifthEditionSpell) => sameName(a.name, b.name) && sameName(a.class || '-', b.class || '-') && a.ability === b.ability;
  const lists = (name: string) => library.spells?.find((s) => sameName(s.name, name))?.classes ?? undefined;
  const castsStill = rows(now.classes).some((c) => sameName(c.name, scope.now.name)) && castingClasses(now).some((c) => sameName(c.name, scope.now.name));
  const wasCasting = scope.what === 'class' && castingClasses(was).some((c) => sameName(c.name, scope.old.name));
  const classGoes = scope.what === 'class' && (scope.whole || (wasCasting && !castsStill));
  const ofClass = (s: { name: string; class?: string; ability?: FifthEditionSpell['ability']; fromChoice?: FifthEditionSpell['fromChoice'] }) => (s.class
    ? sameName(s.class, scope.old.name)
    // Nothing on the row says whose it is: the class's only where its list has the spell.
    : wasCasting && !s.ability && !s.fromChoice && rows(lists(s.name)).some((c) => sameName(c, scope.old.name)) && isSpellOfClass(sheet, s, scope.old.name, lists(s.name)));
  const gone = new Set<number>();
  held.forEach((s, i) => {
    if (s.fromChoice ? keyIsOf(scope, 'old', s.fromChoice.feature) : (classGoes && ofClass(s)) || (old.some((o) => same(o, s)) && !next.some((n) => same(n, s)))) gone.add(i);
  });
  const left = held.map((s) => {
    if (!s.alwaysFrom || !keyIsOf(scope, 'old', s.alwaysFrom.feature)) return s;
    const { alwaysFrom: _from, alwaysPrepared: _always, ...rest } = s;
    return rest;
  });
  const comes = next.filter((n) => (!old.some((o) => same(o, n)) || (classGoes && sameName(n.class, scope.now.name))) && !held.some((s, i) => !gone.has(i) && same(s, n)));
  const names = rows(sheet.spellcasting?.cantrips);
  const [oldNames, nextNames] = [rows(was.spellcasting?.cantrips), rows(now.spellcasting?.cantrips)];
  const has = (list: readonly string[], name: string) => list.some((n) => sameName(n, name));
  return {
    spells: placed(left, gone, comes, 'end'),
    cantrips: [...names.filter((n) => !(classGoes && ofClass({ name: n })) && !(has(oldNames, n) && !has(nextNames, n))), ...nextNames.filter((n) => !has(oldNames, n) && !has(names, n))],
  };
}

const slotTotals = (sheet: Sheet) => ({
  slots: ([1, 2, 3, 4, 5, 6, 7, 8, 9] as const).map((n) => sheet.spellcasting?.slots?.[n]?.total ?? 0),
  pact: sheet.spellcasting?.pactSlots ? { total: sheet.spellcasting.pactSlots.total, level: sheet.spellcasting.pactSlots.level } : null,
});

/** Whether the slots are set by the classes after the change: not where they are typed, nor where the library lacks a class that stays. A new class of the person's own gives none. */
const slotsFollow = (sheet: Sheet, next: Built, scope: Scope): 'yes' | 'own' | 'unsure' =>
  (sheet.slotsMode === 'manual' ? 'own' : next.classes.every((c, i) => c.known || (scope.whole && i === scope.at)) ? 'yes' : 'unsure');

/** The character's level a class's level came at: on record, else counted as if the class had been taken without a break. */
const levelAt = (sheet: Sheet, className: string, before: number) => (n: number) => sheet.levelUps?.find((e) => sameName(e.className, className) && e.classLevel === n)?.level ?? before + n;

/** The score bonuses that go, and those that stay with the new class's name on them. */
function keptBonuses(bonuses: readonly ScoreBonus[], scope: Scope, lostFeats: readonly string[], customStays: boolean): ScoreBonus[] {
  return bonuses.flatMap((b) => {
    if (b.kind === 'feat') return lostFeats.some((f) => sameName(f, b.source)) ? [] : [b];
    if (scope.what === 'species') return !customStays && (b.kind === 'race' || isCustomOrigin(b)) ? [] : [b];
    if (scope.what !== 'class' || !scope.whole || (b.kind !== 'improvement' && b.kind !== 'feature')) return [b];
    const [, name, n] = /^(.*) (\d+)$/.exec(b.source) ?? [];
    if (!name || !sameName(name, scope.old.name)) return [b];
    return b.kind === 'improvement' && scope.carried.has(Number(n)) ? [{ ...b, source: `${scope.now.name} ${n}` }] : [];
  });
}

/** Whether the scores hold what the species gives in their base: a sheet that never said what they are made of. */
const racesUnsaid = (sheet: Sheet, species: string | undefined) => !onRecord(sheet, 'species', species) && !ABILITIES.some((a) => sheet.scoreParts?.[a]?.bonuses.some((b) => b.kind === 'race' || isCustomOrigin(b)));

/** The feats an origin that goes gave. */
const feats = (built: Built, scope: Pick<Scope, 'what' | 'whole' | 'at' | 'carried'>, library: ChangeLibrary): string[] => {
  if (scope.what === 'background') { const f = pickedRow(library.backgrounds, built.state.background)?.data.feat; return f ? [f] : []; }
  if (scope.what === 'species') return scope.whole ? built.state.speciesFeats.flatMap((f) => (f ? [f.name] : [])) : [];
  return scope.whole ? Object.entries(built.classes[scope.at].improvements).flatMap(([n, i]) => (i.mode === 'feat' && i.feat && !scope.carried.has(Number(n)) ? [i.feat.name] : [])) : [];
};

/** One state of the sheet (now, or before a level) with the change made on it. */
function changedAt(sheet: Sheet, old: Built, next: Built, scope: Scope, library: ChangeLibrary): { sheet: Sheet; now: Reference; was: Reference } {
  const levels = new Map((splitOf(sheet, library).length ? splitOf(sheet, library) : old.classes).map((c) => [lower(c.name), c.level]));
  // Of the improvements only those that go: the rest is part of neither character, and stays.
  const goes = { ...old, classes: old.classes.map((c, i) => ({ ...c, improvements: scope.what === 'class' && scope.whole && i === scope.at ? Object.fromEntries(Object.entries(c.improvements).filter(([n]) => !scope.carried.has(Number(n)))) : {} })) };
  const upTo = (built: Built): Built => ({
    ...built,
    classes: built.classes.flatMap((c, i) => {
      const level = levels.get(lower(old.classes[i].name));
      if (!level) return [];
      const final = old.classes[i].level;
      return [{ ...c, level, spells: level < final ? spellsAt(c, level, library) : c.spells, ...(c.subclass && level < c.row.progression.subclassLevel && { subclass: undefined, sub: undefined }) }];
    }),
  });
  // Before the class that changes was taken there is nothing of it to change.
  const [oldThen, nextThen] = [upTo(goes), upTo(next)];
  if (scope.what === 'class' && !levels.has(lower(scope.old.name))) { const same = reference(oldThen, library, sheet); return { sheet, was: same, now: same }; }

  // ── Scores ──
  const lost = scope.feats.old;
  const customStays = !!old.state.customOrigin && equal(old.state.customOrigin, next.state.customOrigin);
  const assumed = scope.what === 'species' && racesUnsaid(sheet, old.state.species?.name);
  const fixed = speciesNumbers(pickedRow(library.species, old.state.species), old.state.species?.subspecies).abilityBonuses;
  const kept = Object.fromEntries(ABILITIES.map((a) => [a, keptBonuses(rows(sheet.scoreParts?.[a]?.bonuses), scope, lost, customStays)])) as Record<Ability, ScoreBonus[]>;
  const rest = Object.fromEntries(ABILITIES.map((a) => {
    const score = sheet.stats[a].score - bonusSum(sheet.scoreParts?.[a]?.bonuses) + bonusSum(kept[a]) - (assumed ? fixed.filter((b) => b.ability === a).reduce((sum, b) => sum + b.value, 0) : 0);
    return [a, { score, modifier: abilityModifier(score) }];
  })) as unknown as Sheet['stats'];
  const newFeats = scope.feats.now;
  const nowAt = scope.what === 'class' ? levelAt(sheet, scope.old.name, old.classes.slice(0, scope.at).reduce((sum, c) => sum + c.level, 0)) : undefined;
  const isNew = (b: ScoreBonus): boolean => {
    if (b.kind === 'feat') return newFeats.some((f) => sameName(f, b.source));
    if (scope.what === 'species') return !customStays && (b.kind === 'race' || isCustomOrigin(b));
    return scope.what === 'class' && scope.whole && sameName(/^(.*) \d+$/.exec(b.source)?.[1], scope.now.name) && (b.kind === 'improvement' || b.kind === 'feature');
  };
  // The bonuses are worked out on the scores as they are without them: what else the creator adds there (the species' beside a new
  // class) stands in `rest` already, and is taken off first. Else a score would seem to reach 20 too early.
  const more = buildOnce(nextThen, library, totalsOf({ stats: rest })).sheet.scoreParts ?? {};
  const base = Object.fromEntries(ABILITIES.map((a) => { const score = rest[a].score - bonusSum(rows(more[a]?.bonuses).filter((b) => !isNew(b))); return [a, { score, modifier: abilityModifier(score) }]; })) as unknown as Sheet['stats'];
  const given = buildOnce(nextThen, library, totalsOf({ stats: base })).sheet.scoreParts ?? {};
  const stats = { ...sheet.stats };
  const scoreParts: ScorePartsField = { ...sheet.scoreParts };
  for (const a of ABILITIES) {
    const comes = rows(given[a]?.bonuses).filter(isNew).map((b) => (b.level !== undefined && nowAt ? { ...b, level: nowAt(Number(/(\d+)$/.exec(b.source)?.[1] ?? newFeatLevel(next, scope, b.source) ?? b.level)) } : b));
    const bonuses = [...(scope.what === 'species' ? [...comes, ...kept[a]] : [...kept[a], ...comes])].sort((x, y) => (x.level ?? 0) - (y.level ?? 0));
    const score = Math.min(30, Math.max(1, rest[a].score + bonusSum(comes)));
    if (score !== stats[a].score) stats[a] = { score, modifier: abilityModifier(score) };
    if (sheet.scoreParts?.[a] || bonuses.length) scoreParts[a] = { base: score - bonusSum(bonuses), bonuses };
  }

  // ── What the two characters have ──
  const was = reference(oldThen, library, sheet);
  const now = reference(nextThen, library, { stats }, { stats: base });
  const proficiency = sheet.proficiencyBonus ?? 0;
  const skills = changedRanks(sheet.skills, was.sheet.skills, now.sheet.skills, proficiency);
  const saves = changedRanks(sheet.savingThrows, was.sheet.savingThrows, now.sheet.savingThrows, proficiency);
  const out: Sheet = {
    ...sheet, stats, ...(Object.keys(scoreParts).length > 0 && { scoreParts }),
    ...changedBoxes(sheet, was.sheet, now.sheet, scope),
    ...(skills.rows && { skills: skills.rows }), ...(saves.rows && { savingThrows: saves.rows }),
    ...(typeof sheet.passivePerception === 'number' && { passivePerception: sheet.passivePerception + (skills.moved.perception ?? 0) }),
  };
  if (sheet.featuresAndTraits || now.sheet.featuresAndTraits?.length) out.featuresAndTraits = changedFeatures(sheet, was.sheet, now.sheet, scope);
  if (sheet.choices) out.choices = sheet.choices.filter((p) => !keyIsOf(scope, 'old', p.feature));

  // ── Names, hit dice, hit points ──
  const next_ = nextThen.state;
  if (scope.what === 'species') out.race = next_.species?.subspecies || next_.species?.name || '';
  if (scope.what === 'background') out.background = next_.background?.name ?? '';
  if (scope.what === 'class') {
    const split = splitOf(sheet, library);
    const made = nextThen.classes[nextThen.classes.findIndex((_, i) => sameName(oldThen.classes[i].name, scope.old.name))];
    const casting = now.sheet.classes?.find((c) => sameName(c.name, made.name))?.casting;
    out.classes = split.map((c) => (sameName(c.name, scope.old.name) ? { name: scope.whole ? made.name : c.name, level: c.level, ...(made.subclass && { subclass: made.subclass }), ...(casting && { casting }) } : c));
    if (scope.whole) {
      out.class = out.classes.length === 1 ? made.name : out.classes.map((c) => `${c.name} ${c.level}`).join(' / ');
      const pools = rows(sheet.hitDice);
      const at = Math.max(pools.findIndex((p) => sameName(p.class, scope.old.name)), pools.length === 1 && split.length === 1 ? 0 : -1);
      out.hitDice = pools.map((p, i) => {
        if (i !== at) return p;
        const { total: _packed, ...pool } = p;
        return { ...pool, class: made.name, die: `d${made.row.progression.hitDie}`, maximum: hitDiceMaximum(p) ?? made.level };
      });
    }
  }
  if (sheet.hp) {
    const rolled = scope.what === 'class' && scope.whole ? rolls(sheet, old, scope).reduce((sum, r) => sum + r.rolled - r.average, 0) : 0;
    const by = (now.sheet.hp?.maximum ?? 0) - (was.sheet.hp?.maximum ?? 0) - rolled;
    const maximum = Math.max(1, sheet.hp.maximum + by);
    // Who stands at 0 stays there; damage taken stays taken.
    out.hp = { ...sheet.hp, maximum, current: sheet.hp.current > 0 ? Math.max(1, sheet.hp.current + maximum - sheet.hp.maximum) : sheet.hp.current };
  }

  // ── Speed and sight: where the sheet still says what the old species gave ──
  if (scope.what === 'species') {
    const [o, n] = [was.sheet, now.sheet];
    const baseOf = (s: Sheet) => s.baseSpeed;
    if (baseOf(n) !== undefined && baseOf(n) !== baseOf(o)) {
      if (sheet.baseSpeed !== undefined && sheet.baseSpeed === (baseOf(o) ?? sheet.baseSpeed)) out.baseSpeed = baseOf(n);
      if (sheet.speed !== undefined && sheet.speed === (baseOf(o) ?? sheet.speed)) out.speed = baseOf(n);
    }
    if ((sheet.darkvisionFeet ?? 0) === (o.darkvisionFeet ?? 0) && (n.darkvisionFeet ?? 0) !== (o.darkvisionFeet ?? 0)) {
      if (n.darkvisionFeet) out.darkvisionFeet = n.darkvisionFeet;
      else delete out.darkvisionFeet;
    }
  }

  // ── Spells and slots ──
  const { spells, cantrips } = changedSpells(sheet, was.sheet, now.sheet, scope, library);
  if (sheet.spellcasting || spells.length || cantrips.length || (scope.what === 'class' && castingClasses(now.sheet).length)) {
    let casting: NonNullable<Sheet['spellcasting']> = { ...sheet.spellcasting, ...((sheet.spellcasting?.spells || spells.length) && { spells }), ...((sheet.spellcasting?.cantrips || cantrips.length) && { cantrips }) };
    const innate = casting.innate?.filter((row) => rows(out.featuresAndTraits).some((f) => lower(nameOf(f)) === row.key.split('|')[0]) || !rows(sheet.featuresAndTraits).some((f) => lower(nameOf(f)) === row.key.split('|')[0]));
    if (casting.innate) casting.innate = innate;
    if (scope.what === 'class') {
      const [before, after] = [slotTotals(was.sheet), slotTotals(now.sheet)];
      if (slotsFollow(sheet, next, scope) === 'yes' && (!equal(before, after) || (scope.whole && !old.classes[scope.at].known))) {
        // Without a class that casts every level stays listed, at none.
        const casts = !!after.pact || after.slots.some((n) => n > 0);
        const { createdSlots, ...plain } = casting;
        casting = withSlots({ ...plain, ...(casts && createdSlots && { createdSlots }) }, { slots: after.slots, pact: after.pact ?? undefined } as unknown as Parameters<typeof withSlots>[1]);
      }
      const casters = castingClasses({ ...now.sheet, spellcasting: { ...now.sheet.spellcasting, class: '', ability: '' } });
      const named = casters.find((c) => sameName(c.name, scope.now.name));
      if (!casting.class?.trim() ? named && !sheet.spellcasting?.ability?.trim() : sameName(casting.class, scope.old.name)) {
        const to = named ?? casters[0];
        casting = { ...casting, class: to?.name ?? '', ability: to ? ABILITY_LABELS[to.ability] : '' };
      }
    }
    out.spellcasting = casting;
  }

  // ── The record ──
  const kind = scope.what;
  // What the species' row let pick counts for its subspecies too, which may ask for more or less of it.
  const [ended, begun] = [twiceOffers(was, now), twiceOffers(now, was)].map((offers) => new Set(offers.map((o) => o.id)));
  const rowPicks = kind === 'species' ? (['origin', 'skills', 'languages', 'feats'] as const).map((part) => originId('species', scope.now.name, part)) : [];
  const ours = (side: 'old' | 'now') => (p: OriginPick) => keyIsOf(scope, side, p.id) || rowPicks.includes(p.id);
  const carried = rows(sheet.originPicks).flatMap((p) => { const n = Number(/^class:.*:feat (\d+)$/.exec(p.id)?.[1]); return ours('old')(p) && scope.carried.has(n) ? [{ ...p, id: classFeatId(scope.now.name, n) }] : []; });
  out.originPicks = [...rows(sheet.originPicks).filter((p) => !ours('old')(p) && !ended.has(p.id)), ...carried, ...rows(now.sheet.originPicks).filter((p) => (ours('now')(p) || begun.has(p.id)) && !p.id.endsWith(':gear'))];
  if (!out.originPicks.length) delete out.originPicks;

  const totals = withStoredTotals(sheet, out);
  if (totals.acMode === 'computed') totals.armorClass = Math.max(1, fifthEditionArmorClassBreakdown(totals).total);
  return { sheet: totals, was, now };
}

/** The class level a new improvement's feat was taken at. */
const newFeatLevel = (built: Built, scope: Scope, name: string) => Object.entries(built.classes[scope.at]?.improvements ?? {}).find(([, i]) => sameName(i.feat?.name, name))?.[0];

/** What the class's picked spells were at an earlier level: no more than it knew, none above what it could cast. */
function spellsAt(c: BuiltClass, level: number, library: ChangeLibrary): BuiltClass['spells'] {
  const prog = withSubclassCasting(c.row, level >= c.row.progression.subclassLevel ? c.sub : undefined).progression;
  const top = highestSpellLevelFor({ kind: prog.casterKind, level }, slotEditionOf(library.edition));
  const row = prog.levels[level - 1];
  if (prog.casterKind === 'none') return [];
  return [...c.spells.filter((s) => s.level === 0).slice(0, row?.cantripsKnown), ...c.spells.filter((s) => s.level > 0 && s.level <= top).slice(0, row?.spellsKnown)];
}

/** The levels of the class that goes whose hit points were rolled, with what the creator counts for them. */
const rolls = (sheet: Sheet, old: Built, scope: Scope) => {
  const c = old.classes[scope.at];
  const die = c.row.progression.hitDie;
  return rows(sheet.levelUps).flatMap((e) => (sameName(e.className, c.name) && e.hpRoll !== undefined
    ? [{ level: e.classLevel, rolled: e.hpRoll, average: scope.at === 0 && e.classLevel === 1 ? die : averageHitDie(die) }] : []));
};

// ── The levels on record ──

/** `now` with the entries it shares with `before` in the places they have there, so that a level's record says only what it added. */
function inOrder<T>(before: readonly T[] | undefined, now: readonly T[] | undefined, key: (v: T) => string): T[] | undefined {
  if (!before || !now) return now as T[] | undefined;
  const left = [...now];
  const slots = before.map((v) => { const at = left.findIndex((x) => key(x) === key(v)); return at < 0 ? undefined : left.splice(at, 1)[0]; });
  // A row replaced at that level (a spell swapped for another) takes the old one's place.
  return [...slots.flatMap((v) => (v !== undefined ? [v] : left.length ? [left.shift()!] : [])), ...left];
}

function alignedTo(before: Sheet, now: Sheet): Sheet {
  const text = (v: unknown) => JSON.stringify(v);
  const out: Sheet = { ...now };
  const set = <K extends keyof Sheet>(key: K, value: Sheet[K] | undefined) => { if (value !== undefined) out[key] = value; };
  set('featuresAndTraits', inOrder(before.featuresAndTraits, now.featuresAndTraits, (f) => { const o = originOf(f); return `${o?.kind}:${o?.owner}:${nameOf(f)}:${rowKey(f)}`; }));
  set('choices', inOrder(before.choices, now.choices, rowKey));
  set('proficienciesAndLanguages', inOrder(before.proficienciesAndLanguages, now.proficienciesAndLanguages, text));
  set('originPicks', inOrder(before.originPicks, now.originPicks, (p) => p.id));
  if (now.spellcasting) {
    const spells = inOrder(before.spellcasting?.spells, now.spellcasting.spells, (s) => `${s.name}|${s.class ?? ''}|${s.ability ?? ''}`);
    const cantrips = inOrder(before.spellcasting?.cantrips, now.spellcasting.cantrips, text);
    out.spellcasting = { ...now.spellcasting, ...(spells && { spells }), ...(cantrips && { cantrips }) };
  }
  return out;
}

/** The entry of a level again, from the two states the change left it between. */
function entryAgain(entry: LevelUpEntry, before: Sheet, now: Sheet, next: Built, scope: Scope): LevelUpEntry {
  const hpGain = (now.hp?.maximum ?? 0) - (before.hp?.maximum ?? 0);
  const changes = levelChanges(before, now);
  if (scope.what !== 'class' || !scope.whole || !sameName(entry.className, scope.old.name)) return { ...entry, hpGain: now.hp ? hpGain : entry.hpGain, changes };
  const c = next.classes[scope.at];
  const { hpRoll: _rolled, ...rest } = entry;
  const was = entry.choices ?? {};
  const made = c.improvements[entry.classLevel];
  const carried = scope.carried.has(entry.classLevel);
  const optional = c.optionalFeatures.filter((n) => c.row.progression.optionalFeatures?.some((f) => f.level === entry.classLevel && sameName(f.name, n)));
  const learned = rows(now.spellcasting?.spells).filter((s) => sameName(s.class, c.name) && !before.spellcasting?.spells?.some((b) => sameName(b.name, s.name) && sameName(b.class, s.class)));
  return {
    ...rest, className: c.name, hpGain,
    choices: {
      hp: 'average',
      ...(c.subclass && entry.classLevel === c.row.progression.subclassLevel && { subclass: c.subclass }),
      ...(carried && !!was.asi && { asi: was.asi }), ...(carried && !!was.feat && { feat: was.feat }),
      ...(made?.mode === 'feat' && made.feat && { feat: made.feat.name }),
      ...(learned.length > 0 && { spells: learned.map((s) => s.name) }),
      ...(optional.length > 0 && { optionalFeatures: optional }),
    },
    changes,
  };
}

// ── The plan ──

const names = (list: ReadonlyArray<BuilderFeat | null>) => list.flatMap((f) => (f?.name.trim() ? [f.name.trim()] : []));

/** What the change makes of the character: the new choice, with the picks given for it and none of the old one's. */
function nextBuilt(old: Built, change: OriginChange, at: number, library: ChangeLibrary): { next: Built; scope: Scope; openImprovements: number[] } {
  const given = change.state;
  const was = old.state;
  const noneOpen: number[] = [];
  /** The feats the old origin gave; the new one's are known once it is built. One taken by another way too stays with that. */
  const gives = (of: Pick<Scope, 'what' | 'whole' | 'at' | 'carried'>): Scope['feats'] => {
    const elsewhere = of.what === 'class' ? [] : old.classes.flatMap((c) => Object.values(c.improvements).flatMap((i) => (i.mode === 'feat' && i.feat ? [i.feat.name] : [])));
    return { old: feats(old, of, library).filter((f) => !elsewhere.some((e) => sameName(e, f))), now: [] };
  };
  const withFeats = (next: Built, scope: Scope, openImprovements: number[]) => ({ next, scope: { ...scope, feats: { ...scope.feats, now: feats(next, scope, library) } }, openImprovements });
  const without = <T>(record: Record<string, T> | undefined, scope: Scope) => Object.fromEntries(Object.entries(record ?? {}).filter(([key]) => !keyIsOf(scope, 'old', key) && !keyIsOf(scope, 'old', `lesson:${key}`))) as Record<string, T>;
  const merged = (base: BuilderState): BuilderState => ({
    ...base, ...given, species: base.species, background: base.background, cls: base.cls, improvements: base.improvements,
    grantPicks: { ...base.grantPicks, ...given.grantPicks }, lessons: { ...base.lessons, ...given.lessons }, choicePicks: given.choicePicks ?? {},
  });
  const freeLanguages = (state: BuilderState) => speciesNumbers(pickedRow(library.species, state.species), state.species?.subspecies).languageChoices ?? 0;

  if (change.what === 'species') {
    const species = given.species ?? null;
    const whole = !sameName(species?.name, was.species?.name);
    const scope: Scope = { feats: gives({ what: 'species', at: 0, whole, carried: new Set() }), what: 'species', at: 0, old: { name: was.species?.name ?? '', sub: was.species?.subspecies }, now: { name: species?.name ?? '', sub: species?.subspecies }, whole, carried: new Set() };
    const base = { ...was, species, grantPicks: without(was.grantPicks, scope), lessons: without(was.lessons, scope) };
    const numbers = speciesNumbers(pickedRow(library.species, species), species?.subspecies);
    const [before, after] = [freeLanguages(was), freeLanguages(base)];
    const own = was.languages.slice(0, before);
    const state = merged({
      // Placed by hand, they are no species': they stay until the person switches them off.
      ...base, flexibleSplit: undefined, speciesChoices: [], speciesSkills: whole ? [] : was.speciesSkills.slice(0, numbers.skillChoices ?? 0), speciesFeats: whole ? [] : was.speciesFeats,
      languages: [...Array.from({ length: after }, (_, i) => (whole ? '' : own[i] ?? '')), ...was.languages.slice(before)],
    });
    return withFeats({ state, classes: old.classes.map((c) => ({ ...c, improvements: {} })) }, scope, noneOpen);
  }
  if (change.what === 'background') {
    const background = given.background ?? null;
    const whole = !sameName(background?.name, was.background?.name);
    const scope: Scope = { feats: gives({ what: 'background', at: 0, whole, carried: new Set() }), what: 'background', at: 0, old: { name: was.background?.name ?? '' }, now: { name: background?.name ?? '' }, whole, carried: new Set() };
    const free = freeLanguages(was);
    const state = merged({ ...was, background, grantPicks: without(was.grantPicks, scope), lessons: without(was.lessons, scope), backgroundSkills: scope.whole ? [] : was.backgroundSkills, languages: scope.whole ? Array.from({ length: free }, (_, i) => was.languages[i] ?? '') : was.languages });
    return withFeats({ state, classes: old.classes.map((c) => ({ ...c, improvements: {} })) }, scope, noneOpen);
  }

  const gone = old.classes[at];
  if (!was.cls || !gone) throw new OriginChangeError('The levels of this character\'s classes do not add up to its level. Set them under All fields first.');
  const cls = given.cls;
  if (!cls?.name.trim()) throw new OriginChangeError('Choose a class.');
  const whole = !sameName(cls.name, gone.name);
  if (whole && old.classes.some((c) => sameName(c.name, cls.name))) throw new OriginChangeError(`This character has levels in ${cls.name} already.`);
  const found = classRow(library, cls);
  const row = found ?? (whole ? emptyClass(cls.name.trim(), cls.hitDie || 8) : gone.row);
  const name = whole ? found?.name ?? cls.name.trim() : gone.name;
  const due = gone.level >= row.progression.subclassLevel || !found;
  const subclass = due && cls.subclass?.trim() ? cls.subclass.trim() : undefined;
  const sub = subRow(library, name, subclass, cls.subclassSource);
  // An improvement stays where the new class has one at that level too: what it went to is no part of the class. The server holds a
  // player to the same levels (backend utils/originBonuses.ts).
  const [before, after] = [asiLevels(gone.row.progression, gone.level), asiLevels(row.progression, gone.level)];
  const settled = (n: number) => !!gone.improvements[n] || before.includes(n) || !gone.known;
  const carried = new Set(whole ? after.filter(settled) : []);
  const scope: Scope = { feats: gives({ what: 'class', at, whole, carried }), what: 'class', at, old: { name: gone.name, sub: gone.subclass }, now: { name, sub: sub?.name ?? subclass }, whole, carried };
  const openImprovements = whole ? after.filter((n) => !carried.has(n)) : noneOpen;
  const improvements = Object.fromEntries(Object.entries(given.improvements ?? {}).filter(([n]) => openImprovements.includes(Number(n)))) as Record<number, Improvement>;
  const spells = (given.spells ?? (whole ? [] : gone.spells)) as BuiltClass['spells'];
  const made: BuiltClass = { name, level: gone.level, ...(subclass && { subclass: sub?.name ?? subclass }), row, sub, known: !!found || gone.known, spells, improvements, optionalFeatures: given.optionalFeatures ?? (whole ? [] : gone.optionalFeatures) };
  if (!found && whole) made.known = false;
  const fresh = whole && at === 0;
  const state = merged({
    ...was, grantPicks: without(was.grantPicks, scope), lessons: without(was.lessons, scope), cls: { name, level: gone.level, hitDie: row.progression.hitDie, ...(made.subclass && { subclass: made.subclass }) }, improvements,
    ...(whole && { spells: [] }), ...(fresh && { classSkills: [], equipmentChoices: [], weaponPicks: {}, wealth: undefined }),
  });
  // Of a further class there are no skills of its list and no gear: the first class's stand.
  if (at !== 0) Object.assign(state, { classSkills: was.classSkills, equipmentChoices: was.equipmentChoices, weaponPicks: was.weaponPicks });
  return withFeats({ state, classes: old.classes.map((c, i) => (i === at ? made : { ...c, improvements: {} })) }, scope, openImprovements);
}

/** What an inventory row says of its item beside how it is carried; the library says it too. */
const ITEM_FACTS = ['weight', 'value', 'requiresAttunement', 'heals', 'consumable', 'useRoll', 'useRollType', 'kind', 'subtype', 'damage', 'properties', 'scroll', 'bonus', 'acBonus', 'charges', 'rarity', 'itemSpells'] as const;
/** What no library item gives a row: the person, or the DM, did. */
const IMPROVED = ['notes', 'attuned', 'imbued', 'effectsOff', 'libraryBonus', 'libraryBaseItemId', 'curse', 'pactWeapon', 'sacredWeapon', 'chosenWeapon'] as const;
const isSet = (v: unknown) => (Array.isArray(v) ? v.length > 0 : typeof v === 'string' ? !!v.trim() : !!v);
/** A fact to compare: what is spent of a count is play. */
const plainFact = (v: unknown) => { const { used: _used, restsLeft: _rests, ...fact } = { ...(v as object) } as Record<string, unknown>; return v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(fact).sort() : v; };

/**
 * Whether a row of the starting gear was made the person's own: improved, or no longer as its library item has it. One without an
 * item came by its name alone, so that anything said of it was written since. `unsure` where the library may be what changed, or
 * does not hold the item any more.
 */
function madeOwn(row: FifthEditionInventoryItem, library: ChangeLibrary): 'own' | 'unsure' | undefined {
  if (IMPROVED.some((f) => isSet(row[f]))) return 'own';
  const item = linkedItem(library.items ?? [], row);
  const from = item ? { ...appliedItem({ name: row.name }, item), ...(item.rarity && { rarity: item.rarity }) } : undefined;
  if (row.effects?.length && !row.libraryEffects) return 'own';
  if (!item && (row.libraryItemId || row.libraryAppliedId)) {
    // Nothing to compare with but the SRD's own tables.
    const [weapon, table, armor] = [rowWeaponStats(row), srdWeaponByName(row.name), srdArmorByName(row.name)];
    const facts = (w: typeof weapon) => w && [w.damage, w.damageType, w.versatile];
    const differs = (weapon && !equal(facts(weapon), facts(table))) || (row.armor && !equal(plainFact(row.armor), plainFact(armor ?? {})));
    return differs || (['bonus', 'acBonus', 'charges', 'rarity', 'itemSpells', 'effects'] as const).some((f) => isSet(row[f])) ? 'unsure' : undefined;
  }
  const armor = from ? from.armor : srdArmorByName(row.name) ?? undefined;
  const differs = ITEM_FACTS.some((f) => isSet(row[f]) && !equal(plainFact(row[f]), plainFact(from?.[f])))
    || (!!row.armor && !equal(plainFact(row.armor), plainFact(armor ?? {}))) || (!!row.effects?.length && !equal(row.effects, from?.effects));
  if (!differs) return undefined;
  return item && libraryChanged(row, item) ? 'unsure' : 'own';
}

/** The starting gear of the old choice out of the inventory and the new one's in. An item changed since is the person's own. */
function changedGear(sheet: Sheet, old: Built, next: Built, scope: Scope, library: ChangeLibrary): { inventory: FifthEditionInventoryItem[]; /** The places emptied, the last first. */ gone: number[]; /** Where the new rows stand. */ at: number; gave: string[]; rows: ChangedRow[] } {
  const held = rows(sheet.inventory);
  const same = { inventory: held, gone: [], at: held.length, gave: [], rows: [] };
  if (scope.what === 'species' || !scope.whole || (scope.what === 'class' && scope.at !== 0)) return same;
  const kind = scope.what;
  const items = (built: Built): BuilderItem[] => (kind === 'class'
    ? startingItems({ ...built.state, cls: { ...built.state.cls!, level: built.classes[0].level } }, built.classes[0].row, undefined, itemNames(library))
    : startingItems({ ...built.state, wealth: undefined }, undefined, pickedRow(library.backgrounds, built.state.background), itemNames(library)));
  const recorded = onRecord(sheet, kind, scope.old.name);
  const gave = recorded ? (readPicks(sheet, originId(kind, scope.old.name, 'gear')) ?? []).map(gearName) : items(old).filter((i) => !/\bweapon$/i.test(i.name));
  const report: ChangedRow[] = [];
  const quantity = new Map<number, number>();
  const gone = new Set<number>();
  const spared = new Set<number>();
  for (const { name, quantity: n } of gave) {
    const named = held.flatMap((r, i) => (!gone.has(i) && !spared.has(i) && sameName(r.name, name) ? [{ i, why: madeOwn(r, library) ?? (held.some((h) => sameName(h.containedIn, r.name)) ? 'own' as const : undefined) }] : []));
    // Of several the one that is still as it was given.
    const found = named.find((r) => !r.why) ?? named[0];
    if (!found) continue;
    const { i: at, why } = found;
    const row = held[at];
    if (why) { spared.add(at); report.push({ group: 'kept', what: 'item', name: row.name, why }); continue; }
    const has = quantity.get(at) ?? row.quantity ?? 1;
    const left = has - n;
    if (left > 0) quantity.set(at, left);
    else gone.add(at);
    report.push({ group: 'taken', what: 'item', name: row.name });
  }
  const worn = held.filter((r, i) => !gone.has(i) && r.equipped);
  const comes = withWornGear(items(next).map((i) => ({ ...i }))).map((r) => {
    // What is worn or in hand stays so: the new piece goes in the pack.
    const taken = r.equipped && worn.some((w) => (r.armor ? !!w.armor && (w.armor.kind === 'shield') === (r.armor.kind === 'shield') : !w.armor));
    if (!taken) return r;
    const { equipped: _on, ...rest } = r;
    return rest;
  });
  report.push(...comes.map((r): ChangedRow => ({ group: 'added', what: 'item', name: r.name })));
  const kept = held.map((r, i) => (quantity.has(i) ? { ...r, quantity: quantity.get(i) } : r));
  const inventory = placed(kept, gone, comes, kind === 'class' ? 'start' : 'end');
  // An attack made the person's own from a weapon that goes stays, with its numbers.
  report.push(...rows(sheet.attacks).filter((a) => gone.has(a.derivedFrom?.inventoryIndex ?? -1)).map((a): ChangedRow => ({ group: 'kept', what: 'attack', name: a.name, why: 'own' })));
  return { inventory, gone: [...gone].sort((a, b) => b - a), at: comes.length ? inventory.indexOf(comes[0]) : 0, gave: comes.map((r) => `${r.quantity} ${r.name}`), rows: report };
}

/**
 * The sheet after a change of species, background or class, what the change does, and the choices it leaves open. Nothing is
 * saved. Throws an OriginChangeError, with a sentence to show, where the change cannot be made.
 */
export function planChange(sheet: Sheet, change: OriginChange, library: ChangeLibrary): PlannedChange {
  const { built: old, unsure } = readBuilt(sheet, library);
  const at = change.what === 'class' && change.of ? old.classes.findIndex((c) => sameName(c.name, change.of)) : 0;
  if (at < 0) throw new OriginChangeError(`This character has no levels in ${change.of}.`);
  const { next, scope, openImprovements } = nextBuilt(old, change, at, library);
  const state: BuilderState = { ...next.state, ...(change.what === 'class' && { spells: next.classes[at].spells, improvements: next.classes[at].improvements }) };
  if (!scope.whole && sameName(scope.old.sub || '-', scope.now.sub || '-')) return { sheet, preview: sheet, rows: [], open: [], state, leftOut: [] };

  // Gear is no level's: worked out once, on the sheet as it is.
  const gear = change.keepGear ? undefined : changedGear(sheet, old, next, scope, library);
  const changed = (was: Sheet) => {
    const made = changedAt(was, old, next, scope, library);
    return { ...made, ...withPicks(gear ? withGear(made.sheet, gear, scope) : made.sheet, rows(library.mappings), next.state.choicePicks ?? {}) };
  };
  const bare = ({ levelUps: _levels, ...rest }: Sheet): Sheet => rest as Sheet;
  const top = changed(sheet);
  // What is shown is what a save writes: Armor Class and speed follow the sheet there.
  const shown = settleDerivedStats(top.sheet);

  const recorded = (): Sheet => {
    const last = bare(top.sheet);
    if (!sheet.levelUps?.length) return { ...last, ...(sheet.levelUps && { levelUps: [] }) };
    // The states before each level, the last first.
    const states: Sheet[] = [];
    const handKept: string[][] = [];
    for (let undone = undoLastLevelUp(sheet, library.mappings); undone; undone = undoLastLevelUp(undone.sheet, library.mappings)) {
      states.unshift(undone.sheet);
      handKept.unshift(undone.kept);
    }
    const made = [...states.map((s) => bare(changed(s).sheet)), last];
    for (let i = 1; i < made.length; i++) made[i] = alignedTo(made[i - 1], made[i]);
    for (let i = made.length - 1; i > 0; i--) {
      for (const field of ['maximum', 'current'] as const) {
        // Hit points set by hand since that level stay what the hand set, as undo leaves them.
        if (handKept[i - 1].includes(`hp.${field}`) && made[i].hp && made[i - 1].hp) made[i - 1] = { ...made[i - 1], hp: { ...made[i - 1].hp!, [field]: made[i].hp![field] } };
      }
    }
    return { ...made[made.length - 1], levelUps: sheet.levelUps.map((entry, i) => entryAgain(entry, made[i], made[i + 1], next, scope)) };
  };
  let finished: Sheet | undefined;
  return {
    get sheet() { return (finished ??= recorded()); },
    preview: shown,
    rows: changedRows(sheet, shown, old, next, scope, top.was, top.now, unsure, gear?.rows ?? [], library),
    open: openChoices(top.sheet, next, scope, top.was, top.now, openImprovements, library, !!old.state.customOrigin && equal(old.state.customOrigin, next.state.customOrigin)), state, leftOut: top.leftOut,
  };
}

/** The sheet with the traded gear, and its attacks still at their items' new places. */
function withGear(sheet: Sheet, gear: ReturnType<typeof changedGear>, scope: Scope): Sheet {
  const out = { ...sheet };
  if (sheet.inventory || gear.inventory.length) out.inventory = gear.inventory;
  if (out.attacks) {
    const left = gear.gone.reduce((attacks, index) => attacksWithoutRow(attacks, index), out.attacks);
    out.attacks = left.map((a) => {
      const index = a.derivedFrom?.inventoryIndex;
      return index === undefined || index < gear.at ? a : { ...a, derivedFrom: { ...a.derivedFrom, inventoryIndex: index + gear.gave.length } };
    });
  }
  if (gear.gave.length) out.originPicks = [...rows(out.originPicks), { id: originId(scope.what, scope.now.name, 'gear'), names: gear.gave }];
  if (out.acMode === 'computed') out.armorClass = Math.max(1, fifthEditionArmorClassBreakdown(out).total);
  return out;
}

// ── What to show ──

/** What the class, species or background gives by itself, without a choice. */
function givenBy(built: Built, scope: Scope, library: ChangeLibrary): Partial<Record<ChangedKind, readonly string[]>> {
  if (scope.what === 'species') {
    const { skills, languages, traits, proficiencies } = speciesNumbers(pickedRow(library.species, built.state.species), built.state.species?.subspecies);
    return { feature: traits, skill: skills, languages, armor: proficiencies, weapons: proficiencies, tools: proficiencies };
  }
  if (scope.what === 'background') { const data = pickedRow(library.backgrounds, built.state.background)?.data; return { skill: data?.skills, tools: data?.tools, languages: data?.languages }; }
  const { level, row: { progression: { savingThrows, proficiencies, levels } } } = built.classes[scope.at];
  return {
    feature: levels.slice(0, level).flatMap((l) => l.features).filter((f) => f !== ASI_FEATURE),
    // A further class gives neither its saving throws nor all of its proficiencies.
    ...(scope.at === 0 && { save: savingThrows, armor: entriesOf(proficiencies?.armor ?? ''), weapons: entriesOf(proficiencies?.weapons ?? ''), tools: entriesOf(proficiencies?.tools ?? '') }),
  };
}

function changedRows(was: Sheet, now: Sheet, old: Built, next: Built, scope: Scope, gives: Reference, comes: Reference, unsure: readonly Unsure[], gear: readonly ChangedRow[], library: ChangeLibrary): ChangedRow[] {
  const out: ChangedRow[] = [];
  const diff = (what: ChangedKind, before: readonly string[], after: readonly string[]) => {
    const left = [...after];
    for (const name of before) { const at = left.findIndex((n) => n === name); if (at >= 0) left.splice(at, 1); else out.push({ group: 'taken', what, name }); }
    for (const name of left) out.push({ group: 'added', what, name });
  };
  const figure = (what: ChangedKind, name: string, from: number | undefined, to: number | undefined, why?: ChangedRow['why']) => { if ((from ?? 0) !== (to ?? 0)) out.push({ group: 'changed', what, name, from: from ?? 0, to: to ?? 0, ...(why && { why }) }); };
  const isFeat = (f: string | FeatureEntry) => originOf(f)?.kind === 'feat';
  const features = (sheet: Sheet, feat_: boolean) => rows(sheet.featuresAndTraits).filter((f) => isFeat(f) === feat_).map(nameOf);
  diff('feature', features(was, false), features(now, false));
  diff('feat', features(was, true), features(now, true));
  // What the person wrote on a feature or spell that goes: nothing but the Undo brings it back.
  const wrote = (f: string | FeatureEntry) => {
    const from = typeof f === 'string' ? undefined : rows(gives.sheet.featuresAndTraits).find((g) => baseFeatureName(nameOf(g)) === baseFeatureName(f.name));
    const text = (entry: unknown) => ((entry as FeatureEntry).description ?? '').replace(/\s+/g, ' ').trim();
    return !!from && ((!!text(f) && text(f) !== text(from)) || Object.values((f as FeatureEntry).blocksMode ?? {}).includes('manual'));
  };
  const stays = (list: readonly unknown[], entry: unknown) => list.some((e) => nameOf(e as FeatureEntry) === nameOf(entry as FeatureEntry));
  for (const f of rows(was.featuresAndTraits)) if (wrote(f) && !stays(rows(now.featuresAndTraits), f)) out.push({ group: 'taken', what: 'ownText', name: nameOf(f) });
  for (const s of rows(was.spellcasting?.spells)) if (s.description?.trim() && !stays(rows(now.spellcasting?.spells), s)) out.push({ group: 'taken', what: 'ownText', name: s.name });
  const skilled = (sheet: Sheet, n: number) => SKILLS.filter((s) => rank(sheet.skills?.[s.key]) >= n).map((s) => s.label);
  diff('skill', skilled(was, 1), skilled(now, 1));
  diff('expertise', skilled(was, 2), skilled(now, 2));
  const saving = (sheet: Sheet) => ABILITIES.filter((a) => sheet.savingThrows?.[a]?.proficient).map((a) => a[0].toUpperCase() + a.slice(1));
  diff('save', saving(was), saving(now));
  const [before, after] = [boxesOf(was), boxesOf(now)];
  for (const box of BOXES) diff(box, before[box], after[box]);
  const spells = (sheet: Sheet) => [...rows(sheet.spellcasting?.cantrips), ...rows(sheet.spellcasting?.spells).map((s) => s.name)];
  diff('spell', spells(was), spells(now));
  out.push(...gear);
  const assumed = scope.what === 'species' && racesUnsaid(was, old.state.species?.name) ? 'assumed' as const : undefined;
  for (const a of ABILITIES) figure('score', a[0].toUpperCase() + a.slice(1), was.stats[a].score, now.stats[a].score, assumed);
  figure('hitPoints', 'Hit point maximum', was.hp?.maximum, now.hp?.maximum);
  if (scope.what === 'class') {
    figure('hitDie', scope.now.name, old.classes[scope.at].row.progression.hitDie, hitDieOf(now, scope.now.name, {}));
    if (scope.whole) for (const r of rolls(was, old, scope)) out.push({ group: 'taken', what: 'hitPointRoll', name: `${scope.old.name} ${r.level}`, from: r.rolled, to: averageHitDie(hitDieOf(now, scope.now.name, {}) ?? 8) });
    const [s, t] = [slotTotals(was), slotTotals(now)];
    s.slots.forEach((n, i) => figure('slots', `Level ${i + 1}`, n, t.slots[i]));
    figure('slots', 'Pact Magic', s.pact?.total, t.pact?.total);
    for (const n of scope.carried) if (old.classes[scope.at].improvements[n]) out.push({ group: 'kept', what: 'score', name: `${scope.now.name} ${n}`, why: 'carried' });
  }
  figure('armorClass', 'Armor Class', was.armorClass, now.armorClass);
  figure('speed', 'Speed', was.speed, now.speed);
  figure('darkvision', 'Darkvision', was.darkvisionFeet, now.darkvisionFeet);

  // ── What stays, of the kinds the change is about ──
  const keep = (what: ChangedKind, list: readonly string[], why: ChangedRow['why'] = 'own') => { for (const name of new Set(list)) if (!out.some((r) => r.what === what && r.name === name && r.group === 'kept')) out.push({ group: 'kept', what, name, why }); };
  for (const u of unsure) {
    const owns = u.of === scope.what && (sameName(u.owner, scope.old.name) || sameName(u.owner, scope.old.sub));
    if (!owns || u.kind === 'other') continue;
    const still = u.kind === 'skill' ? skilled(now, 1) : u.kind === 'expertise' ? skilled(now, 2) : after[u.kind];
    keep(u.kind, u.names.filter((n) => still.includes(n)), 'unsure');
  }
  const unexplained = (held: readonly string[], given: readonly string[], left: readonly string[]) => held.filter((n) => left.includes(n) && !given.some((g) => sameName(g, n)));
  const doubtful = (what: ChangedKind) => out.filter((r) => r.group === 'kept' && r.what === what).map((r) => r.name);
  // Of an origin the library does not hold nobody can say what it gave.
  const held = scope.what === 'class' ? old.classes[scope.at].known : scope.what === 'species' ? !!pickedRow(library.species, old.state.species) : !!pickedRow(library.backgrounds, old.state.background);
  const why = held || !scope.old.name || !scope.whole ? 'own' : 'unsure';
  keep('feature', rows(was.featuresAndTraits).filter((f) => !originOf(f) && !rows(gives.sheet.featuresAndTraits).some((g) => baseFeatureName(nameOf(g)) === baseFeatureName(nameOf(f)))).map(nameOf).filter((n) => rows(now.featuresAndTraits).some((f) => nameOf(f) === n)), why);
  keep('skill', unexplained(skilled(was, 1), skilled(gives.sheet, 1), skilled(now, 1)).filter((n) => !doubtful('skill').includes(n)), why);
  if (scope.what === 'class') {
    keep('save', unexplained(saving(was), saving(gives.sheet), saving(now)), why);
    const follow = slotsFollow(was, next, scope);
    const slotted = (sheet: Sheet) => { const t = slotTotals(sheet); return !!t.pact || t.slots.some((n) => n > 0); };
    // Also none typed, where the new class would give some.
    if (follow !== 'yes' && (slotted(was) || slotted(comes.sheet)) && equal(slotTotals(was), slotTotals(now))) keep('slots', ['Spell slots'], follow);
    // Increases an older sheet has in the scores themselves.
    const gone = old.classes[scope.at];
    const levels = gone.known ? asiLevels(gone.row.progression, gone.level) : [...scope.carried];
    if (scope.whole && !onRecord(was, 'class', gone.name)) keep('score', levels.filter((n) => !gone.improvements[n]).map((n) => `${gone.name} ${n}`), 'unsure');
  }
  const given = boxesOf(gives.sheet);
  for (const box of BOXES) keep(box, unexplained(before[box], given[box], after[box]).filter((n) => !doubtful(box).includes(n)), why);
  if (scope.what === 'class') keep('spell', rows(was.spellcasting?.spells).filter((s) => !s.class && !s.ability && !s.fromChoice).map((s) => s.name).filter((n) => spells(now).includes(n)));
  if (scope.what === 'species') {
    const numbers = speciesNumbers(pickedRow(library.species, old.state.species), old.state.species?.subspecies);
    // The new species' own do not come beside them.
    if (old.state.customOrigin && equal(old.state.customOrigin, next.state.customOrigin)) keep('score', [CUSTOM_ORIGIN], customUnsaid(was, old) ? 'unsure' : 'own');
    if (assumed && why === 'unsure') keep('score', [`Bonuses of ${scope.old.sub || scope.old.name}`], 'unsure');
    if (assumed && (numbers.abilityChoices || numbers.flexibleAbilities)) keep('score', [`Free bonuses of ${scope.old.sub || scope.old.name}`], 'unsure');
  }
  const [one, other] = [givenBy(old, scope, library), givenBy(next, scope, library)];
  const on: Partial<Record<ChangedKind, string[]>> = { feature: features(now, false), skill: skilled(now, 1), save: saving(now), ...after };
  for (const [what, names_] of Object.entries(on) as Array<[ChangedKind, string[]]>) {
    keep(what, names_.filter((n) => [one, other].every((by) => by[what]?.some((g) => sameName(g, n))) && !out.some((r) => r.what === what && r.name === n)), 'both');
  }
  return out;
}

/** The languages picked for the origin that changes: the species' stand first in the list (`own` of them), then the background's (`others`), and past both what was picked beyond a number. */
export const languagePicks = (what: 'species' | 'background', languages: readonly string[], own: number, others: number): string[] =>
  (what === 'background' ? languages.slice(own) : [...languages.slice(0, own), ...languages.slice(own + others)]).filter(Boolean);
/** The list with `names` picked for that origin, the other's in their places. */
export function withLanguagePicks(what: 'species' | 'background', languages: readonly string[], own: number, others: number, names: readonly string[]): string[] {
  const at = (list: readonly string[], from: number, n: number) => Array.from({ length: n }, (_, i) => list[from + i] ?? '');
  return what === 'background' ? [...at(languages, 0, own), ...at(names, 0, Math.max(others, names.length))] : [...at(names, 0, own), ...at(languages, own, others), ...names.slice(own)];
}

/** The choices the new origin asks for, in the creator's terms. */
function openChoices(sheet: Sheet, next: Built, scope: Scope, was: Reference, now: Reference, improvements: readonly number[], library: ChangeLibrary, /** A Custom origin from before, which the change leaves as it is. */ customStays: boolean): OpenChoice[] {
  /** A feat with its name, and with the score it raises where the player says which. */
  const whole = (feat: BuilderFeat | null | undefined) => !!feat?.name.trim() && (!feat.id || !pickedRow(library.feats, feat)?.data.abilityBonus || !!featBonus(feat, rows(library.feats)));
  /** Filled in whole, as the creator counts it (characterBuilder.ts chosenImprovements). */
  const made = (i: Improvement | undefined) => !!i && (i.mode === 'feat' ? whole(i.feat) : new Set(i.abilities.filter(Boolean)).size >= (i.mode === 'one' ? 1 : 2));
  // Held twice only since the change.
  const twice = new Set(twiceOffers(now, was).map((o) => o.id));
  const { state } = next;
  const out: OpenChoice[] = [];
  const left = (asked: number, got: number) => Math.max(0, asked - got);
  const held = new Set(SKILLS.filter((s) => rank(sheet.skills?.[s.key]) > 0).map((s) => s.label));
  const allSkills = SKILLS.map((s) => s.label);
  const skills = (field: 'classSkills' | 'speciesSkills' | 'backgroundSkills', asked: number | undefined, from: readonly string[] | undefined) => {
    const chosen = state[field].filter(Boolean);
    if (asked) out.push({ kind: 'skills', field, count: asked, from: (from?.length ? [...from] : allSkills).filter((s) => !held.has(s) || chosen.includes(s)), chosen, left: left(asked, chosen.length) });
  };
  const languages = (what: 'species' | 'background', asked: number | undefined) => {
    const chosen = languagePicks(what, state.languages, numbers.languageChoices ?? 0, pickedRow(library.backgrounds, state.background)?.data.languageChoices ?? 0);
    const known = boxesOf(sheet).languages;
    if (asked) out.push({ kind: 'languages', field: 'languages', count: asked, from: SRD_LANGUAGES.filter((l) => chosen.includes(l) || !known.some((k) => sameName(k, l))), chosen, left: left(asked, chosen.length) });
  };
  const numbers = speciesNumbers(pickedRow(library.species, state.species), state.species?.subspecies);
  if (scope.what === 'species') {
    const values = numbers.flexibleAbilities ? flexibleValues(state) : Array<number>(numbers.abilityChoices ?? 0).fill(1);
    if (state.customOrigin) {
      const places = customPlaces(numbers, state.customOrigin);
      const chosen = places.flatMap((p) => (p.ability ? [p.ability] : []));
      out.push({ kind: 'abilities', field: 'customOrigin', values: places.map((p) => p.value), chosen, left: customStays ? 0 : left(places.length, chosen.length) });
    } else if (values.length || (originValues(numbers).length > 0 && originValues(numbers).length < ABILITIES.length)) {
      const chosen = state.speciesChoices.slice(0, values.length).filter(Boolean);
      out.push({ kind: 'abilities', field: 'speciesChoices', values, chosen, left: left(values.length, chosen.length) });
    }
    skills('speciesSkills', numbers.skillChoices, numbers.skillsFrom);
    languages('species', numbers.languageChoices);
    if (numbers.featChoices) { const chosen = names(state.speciesFeats).slice(0, numbers.featChoices); out.push({ kind: 'feats', field: 'speciesFeats', count: numbers.featChoices, chosen, left: left(numbers.featChoices, state.speciesFeats.slice(0, numbers.featChoices).filter(whole).length) }); }
  }
  if (scope.what === 'background') {
    const data = pickedRow(library.backgrounds, state.background)?.data;
    skills('backgroundSkills', data?.skillChoices?.count, data?.skillChoices?.from);
    languages('background', data?.languageChoices);
  }
  if (scope.what === 'class') {
    const c = next.classes[scope.at];
    const prog = withSubclassCasting(c.row, c.sub).progression;
    if (c.level >= prog.subclassLevel && c.known && (scope.whole || !c.subclass)) {
      out.push({ kind: 'subclass', field: 'cls', title: prog.subclassTitle ?? 'Subclass', options: rows(library.subclasses).filter((s) => !s.className || sameName(s.className, c.name)).map((s) => s.name), left: c.subclass ? 0 : 1 });
    }
    if (scope.at === 0 && scope.whole) {
      skills('classSkills', prog.skillChoices?.count, prog.skillChoices?.from);
      (prog.startingEquipment ?? []).forEach((options, line) => {
        const chosen = Math.min(state.equipmentChoices[line] ?? 0, options.length - 1);
        const key = weaponPickKey(line, options[chosen]);
        const open = weaponSlots(prog.startingEquipment!, state.equipmentChoices).filter((s) => s.line === line && !state.weaponPicks?.[key]?.[s.n]).length;
        if (options.length > 1 || open) out.push({ kind: 'gear', field: 'equipmentChoices', line, options: [...options], chosen, left: open });
      });
    }
    for (const level of improvements) out.push({ kind: 'improvement', field: 'improvements', level, left: made(c.improvements[level]) ? 0 : 1 });
    const row = prog.levels[c.level - 1];
    const known = row?.spellsKnown ?? (scope.whole ? spellbookSize(c.name, c.level) : undefined) ?? 0;
    // Another subclass asks for spells only where it is what casts.
    if ((scope.whole || c.row.progression.casterKind === 'none') && (row?.cantripsKnown || known)) {
      const [cantrips, spells] = [c.spells.filter((s) => s.level === 0).length, c.spells.filter((s) => s.level > 0).length];
      const taught = now.lessons.filter((l) => l.pick?.withinKnown && keyIsOf(scope, 'now', lessonId(l.key))).reduce((sum, l) => sum + (state.lessons?.[l.key]?.spells.length ?? 0), 0);
      out.push({ kind: 'spells', field: 'spells', cantrips: { count: row?.cantripsKnown ?? 0, chosen: cantrips }, spells: { count: known, chosen: spells + taught }, left: left(row?.cantripsKnown ?? 0, cantrips) + left(known, spells + taught) });
    }
  }
  for (const offer of now.offers) if (keyIsOf(scope, 'now', offer.id) || twice.has(offer.id)) out.push({ kind: 'grant', field: 'grantPicks', offer, left: left(offer.count, offer.chosen.length) });
  for (const lesson of now.lessons) if (lesson.pick && keyIsOf(scope, 'now', lessonId(lesson.key))) out.push({ kind: 'lesson', field: 'lessons', lesson, left: left(lesson.pick.count, state.lessons?.[lesson.key]?.spells.length ?? 0) });
  for (const choice of sheetChoices(sheet, rows(library.mappings))) if (keyIsOf(scope, 'now', choice.feature) && choice.count > 0) out.push({ kind: 'feature', field: 'choicePicks', choice, left: choice.open });
  return out;
}

// ── The new class's hit dice ──

/** The levels of a class whose hit points are its hit die's, rolled or average: every one but the character's first, which is the whole die. */
export function hitDieLevels(sheet: Sheet, className: string): number[] {
  const at = rows(sheet.classes).findIndex((c) => sameName(c.name, className));
  const level = at < 0 ? 0 : sheet.classes![at].level;
  return Array.from({ length: level }, (_, i) => i + 1).filter((n) => at > 0 || n > 1);
}

/**
 * The changed sheet with the new class's hit dice as rolled instead of the average `planChange` counts, by class level.
 * A level on record keeps its roll, as one gained by the level-up does.
 */
export function withHitDieRolls(sheet: Sheet, className: string, rolled: Readonly<Record<number, number>>): Sheet {
  const average = averageHitDie(hitDieOf(sheet, className, {}) ?? 8);
  const by = (level: number) => (rolled[level] === undefined ? 0 : rolled[level] - average);
  const entries = rows(sheet.levelUps);
  const onRecord = new Set(entries.filter((e) => sameName(e.className, className)).map((e) => e.classLevel));
  let sum = hitDieLevels(sheet, className).filter((n) => !onRecord.has(n)).reduce((all, n) => all + by(n), 0);
  const levelUps = entries.map((e): LevelUpEntry => {
    const own = sameName(e.className, className) && hitDieLevels(sheet, className).includes(e.classLevel) && rolled[e.classLevel] !== undefined;
    const [before, after] = [sum, sum + (own ? by(e.classLevel) : 0)];
    sum = after;
    if (!before && !after && !own) return e;
    return {
      ...e,
      ...(own && { hpRoll: rolled[e.classLevel], hpGain: e.hpGain + after - before, choices: { ...e.choices, hp: 'roll' as const } }),
      // What undoing the level puts back counts the dice before it too.
      changes: e.changes.map((c) => ((c.path === 'hp.maximum' || c.path === 'hp.current') && typeof c.before === 'number' && typeof c.after === 'number'
        ? { ...c, before: c.before + before, after: c.after + after } : c)),
    };
  });
  const hp = sheet.hp && { ...sheet.hp, maximum: Math.max(1, sheet.hp.maximum + sum), current: sheet.hp.current > 0 ? Math.max(1, sheet.hp.current + sum) : sheet.hp.current };
  return { ...sheet, ...(hp && { hp }), ...(sheet.levelUps && { levelUps }) };
}

// ── What a screen hands in ──

/** The creator's fields a change of one kind may hold. Any other (gold, scores, a name) is no part of it and stays as the sheet has it. */
const FIELDS: Readonly<Record<OriginChange['what'], readonly (keyof BuilderState)[]>> = {
  species: ['species', 'speciesChoices', 'flexibleSplit', 'customOrigin', 'speciesSkills', 'speciesFeats', 'languages', 'lessons', 'grantPicks', 'choicePicks'],
  background: ['background', 'backgroundSkills', 'languages', 'lessons', 'grantPicks', 'choicePicks'],
  class: ['cls', 'classSkills', 'improvements', 'optionalFeatures', 'equipmentChoices', 'weaponPicks', 'spells', 'lessons', 'grantPicks', 'choicePicks'],
};
const fieldsOf = (what: OriginChange['what'], state: Partial<BuilderState>): Partial<BuilderState> =>
  Object.fromEntries(FIELDS[what].filter((f) => state[f] !== undefined).map((f) => [f, state[f]]));

const CHOSEN = { species: 'species', background: 'background', class: 'cls' } as const;
const partOf = (o: object | null | undefined) => (o && ('subclass' in o ? o.subclass : 'subspecies' in o ? o.subspecies : undefined)) || '';
const sameOne = (a: { name: string; source?: string } | null | undefined, b: { name: string; source?: string } | null | undefined) =>
  !!a && !!b && sameName(a.name, b.name) && (!a.source || !b.source || a.source === b.source);

/** The picks of a change after one more: another one starts them anew, and the one the sheet has is no change at all. */
export function addedPick(what: OriginChange['what'], stored: BuilderState, picks: Partial<BuilderState>, patch: Partial<BuilderState>): Partial<BuilderState> {
  const key = CHOSEN[what];
  const has = stored[key], next = patch[key], now = picks[key] ?? has;
  if (next === undefined) return { ...picks, ...fieldsOf(what, patch) };
  // The species' list clears a Custom origin for a new character; a finished one's stays until it is switched off.
  const { customOrigin: _cleared, ...given } = fieldsOf(what, patch);
  const added = { ...picks, ...given };
  if (sameOne(next, has) && (!sameOne(now, has) || partOf(next) === partOf(has))) return {};
  return sameOne(next, now) ? added : given;
}

/**
 * Whether a player in a campaign could bring the old one back: the server lets them have the score bonuses that the rows they are
 * sent (`sent`) give, no others (backend utils/originBonuses.ts). A background, and another subclass alone, touch no bonus.
 */
export function bringsBack(now: Sheet, before: Sheet, change: Pick<OriginChange, 'what' | 'of'> & { now: string }, sent: ChangeLibrary): boolean {
  const was = storedState(before, sent, change.of);
  const old = change.of ?? was.cls?.name;
  if (change.what === 'background' || (change.what === 'class' && sameName(old, change.now))) return true;
  if (change.what === 'species' ? !pickedRow(sent.species, was.species) : !sent.classes.some((c) => sameName(c.name, old))) return false;
  const bonuses = (sheet: Sheet) => ABILITIES.map((a) => rows(sheet.scoreParts?.[a]?.bonuses).map((b) => `${b.kind}|${lower(b.source)}|${b.amount}`).sort());
  const back = planChange(now, { what: change.what, ...(change.what === 'class' && { of: change.now }), state: fieldsOf(change.what, was) }, sent);
  return equal(bonuses(back.preview), bonuses(before));
}

/** The library ids a sheet's rows link to (backend services/itemLinks.ts sheetItemLinks and sheetSpellLinks). */
const linksOf = (sheet: Sheet) => {
  const ids = (list: ReadonlyArray<string | undefined>) => list.filter((id): id is string => !!id);
  return {
    items: ids(rows(sheet.inventory).flatMap((r) => [r.libraryItemId, r.libraryAppliedId, r.libraryBaseItemId])),
    spells: ids([...rows(sheet.spellcasting?.spells).flatMap((s) => [s.librarySpellId, s.libraryAppliedId]), ...rows(sheet.inventory).flatMap((r) => rows(r.itemSpellIds))]),
  };
};
/** What a sheet says by name, which is how the server knows its DM only entries (backend services/heldEntries.ts namesOnSheet). */
const saidBy = (sheet: Sheet) => {
  const key = (names_: ReadonlyArray<string | undefined>) => new Set(names_.flatMap((name) => (name ? [nameKey({ name })] : [])));
  return {
    classes: key([sheet.class, ...rows(sheet.classes).map((c) => c.name)]), subclasses: key(rows(sheet.classes).map((c) => c.subclass)),
    species: key([sheet.race]), backgrounds: key([sheet.background]), feats: key(rows(sheet.featuresAndTraits).map(nameOf)),
    mappings: new Set([...rows(sheet.featuresAndTraits).map(nameOf), ...readChoicePicks(sheet.choices).map((p) => p.option)].map(mappingName)),
  };
};

/**
 * Whether the change takes something off the sheet that its player cannot put back: the server takes no link to an item or spell
 * they are not sent (`sent`; a hidden item is sent for as long as they have it), and a name the DM keeps back (`held`) comes
 * back without its book. Else an undo would be refused, or bring less than there was.
 * shortcut: a spell or item of a book the campaign switched off counts as lost too, though the server would take it; let the held entries name the links when that matters.
 */
export function leavesForGood(now: Sheet, before: Sheet, sent: ChangeLibrary, held: HeldEntries | undefined): boolean {
  const [had, has] = [linksOf(before), linksOf(now)];
  const may = { items: new Set(rows(sent.items).flatMap((i) => (i.hidden ? [] : [i.id, i.baseItemId]))), spells: new Set(rows(sent.spells).map((s) => s.id)) };
  if ((['items', 'spells'] as const).some((kind) => had[kind].some((id) => !has[kind].includes(id) && !may[kind].has(id)))) return true;
  const [said, still] = [saidBy(before), saidBy(now)];
  const gone = (kind: keyof HeldEntries, names_: readonly string[]) => names_.some((n) => said[kind].has(n) && !still[kind].has(n));
  return (['classes', 'subclasses', 'backgrounds', 'feats'] as const).some((kind) => rows<{ name: string }>(held?.[kind]).some((row) => gone(kind, [nameKey({ name: row.name })])))
    || rows(held?.species).some((row) => gone('species', [row.name, ...row.data.subspecies.flatMap((s) => [s.name, `${s.name} ${row.name}`])].map((name) => nameKey({ name }))))
    || rows(held?.mappings).some((m) => gone('mappings', [m.name, ...rows(m.mapping.choice?.options).map((o) => mappingName(o.name))]));
}
