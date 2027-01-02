// Added for Mistwarden on 2026-12-06.
// ============================================
// The level-up assistant's engine: a 5E sheet and the player's choices in,
// the new sheet and a history entry out. Pure: no React, no requests.
//
// Free entry wins. The engine writes plain values into the sheet's own
// fields once; nothing is recomputed later, and the player may change any of
// it by hand. The entry records each field it changed (before → after, or
// the entries it appended to a list), so undo puts back only what still
// holds what the level-up wrote, as the fog undo does (map/fogHistory.ts).
//
// Rules: SRD 5.1 ("Leveling Up", "Multiclassing"). The class data comes from
// the class library (backend validators/classes.ts), whose progression this
// file mirrors.
// ============================================

import type {
  FifthEditionCharacterData,
  FifthEditionClassLevel,
  FifthEditionSpell,
  FifthEditionSpellcasting,
  LevelUpChange,
  LevelUpEntry,
} from '@/types/game-systems/fifthEdition';
import {
  ABILITY_LABELS,
  type AbilityKey,
  abilityModifier,
  classCastingOf,
  highestSpellLevelFor,
  proficiencyBonusForLevel,
  slotEditionOf,
  spellSlotPools,
  type CasterKind,
  type SpellSlotPools,
} from '@/utils/rules/fifthEdition';
import { sameName } from './onePerName';
import { SPELL_SWAPPERS } from '@/utils/rules/classSpells';
import { classSpellAbility, isSpellOfClass, sheetSpellAbility } from '@/utils/rules/spellAbility';
import { withStoredTotals } from '@/utils/rules/storedTotals';
import { abilityScoreBonus, hpMaxPerLevelBonus, sheetModifiers, unarmoredDefenseClass } from '@/utils/rules/effects/evaluate';
import { classMinimums, mayMulticlassInto, type MulticlassMinimum, type TableRules } from '@/utils/rules/tableRules';
import { sheetIsDead } from '@/utils/rules/hitPoints';
import { bonusSum, withScoreBonus, withoutLevelBonuses, type ScoreBonus } from '@/utils/rules/scoreParts';
import { ROW_PATH, equal, isObject, rowKey, sheetChanges } from '@/utils/rules/sheetChanges';
import { hitDiceMaximum } from '@/utils/hitDice';
import { IMPORTED_SPELL_PREFIX, levelInWords } from '@/utils/spells';
import { addFeaturesWithUses } from '@/utils/featureUses';
import { collectSheetFeatures, readFeatureEntries, type FeatureEntry, type FeatureUses, type ListSpell } from '@/utils/featureEntries';
import { classFeatId, originId, withPickRecords } from '@/utils/originPicks';
import { applyGrants, grantOffers, grantSources, multiclassSource, type GrantOffer, type GrantPicks } from '@/utils/profGrants';
import { baseFeatureName, mappedEntry, mappingName, readFeatureOrigin, recountedUses, resolveMapping, withAlwaysPrepared, withoutLaterSpells, type FeatureOrigin, type LearnSpells, type MappingRow, type ProfGrant } from '@/utils/rules/effects';

export type Ability = 'strength' | 'dexterity' | 'constitution' | 'intelligence' | 'wisdom' | 'charisma';
export type { CasterKind } from '@/utils/rules/fifthEdition';

/** A feature of a class row that may be taken at `level`: beside the class's own, or in the place of the one `replaces` names. */
export interface OptionalFeature { name: string; level: number; replaces?: string }

/** As backend validators/classes.ts ClassProgressionSchema. */
/** The schools a class's levelled spells come from (backend validators/classes.ts spellSchoolsSchema). */
export interface SpellSchools { schools: string[]; freeAt?: number[] }

/** Whether a spell is none the limit covers: levelled, of a school the library names, and not one of the class's. */
export const outsideSchools = (limit: SpellSchools | undefined, spell: { level: number; school?: string | null }): boolean =>
  !!limit && spell.level > 0 && !!spell.school?.trim() && !limit.schools.some((s) => sameName(s, spell.school!));

/** What a picker says of a spell the limit refuses. */
export const schoolRefusal = (limit: SpellSchools, spell: { name: string; school?: string | null }): string =>
  `${spell.name} is ${spell.school}: the class learns ${limit.schools.join(' or ')} spells here.`;

export interface ClassProgression {
  hitDie: number;
  savingThrows: Ability[];
  casterKind: CasterKind;
  spellcastingAbility?: Ability;
  /** A class that prepares: the ability's modifier (the spellcasting ability's where absent) plus the class level or half of it. */
  preparedSpells?: { level: 'full' | 'half'; ability?: Ability };
  spellSchools?: SpellSchools;
  /** Gold to take in place of the class's starting equipment. */
  startingWealth?: { dice: string; times?: number };
  /** What a new character has on top from a level on. */
  startingAtLevel?: Array<{ level: number; gold?: number; items?: string[] }>;
  /** What multiclassing asks and gives, in place of the SRD tables' entry for the class's name. */
  multiclass?: { minimums?: MulticlassMinimum; proficiencies?: ProfGrant[] };
  /** Features the class may take at a level while the campaign's Optional features rule is on, each added or in the place of `replaces`. */
  optionalFeatures?: OptionalFeature[];
  subclassTitle?: string;
  subclassLevel: number;
  levels: Array<{
    features: string[];
    cantripsKnown?: number;
    spellsKnown?: number;
    pactSlots?: { count: number; level: number };
    columns?: Record<string, string>;
  }>;
  /** For the character builder: the skills to pick from (empty: any), proficiencies and starting equipment lines of options. */
  skillChoices?: { count: number; from: string[] };
  proficiencies?: { armor?: string; weapons?: string; tools?: string };
  startingEquipment?: string[][];
}

export interface SubclassProgression {
  /** `listSpells`: spells the feature adds to the class's spell list. */
  features: Array<{ level: number; name: string; listSpells?: ListSpell[] }>;
  /** As backend validators/classes.ts SubclassProgressionSchema: a subclass that casts where its class does not. */
  spellcasting?: {
    casterKind: CasterKind;
    spellcastingAbility?: Ability;
    spellSchools?: SpellSchools;
    /** By class level, 1 to 20. */
    levels?: Array<{ cantripsKnown?: number; spellsKnown?: number }>;
  };
}

/** A class as the library serves it; texts are null for a reader without the right. */
export interface LibraryClass {
  name: string;
  /** As the library stores it: "srd", "custom", or "custom:<tag>" for an imported book's. */
  source: string;
  progression: ClassProgression;
  featureTexts?: Record<string, string> | null;
  /** A feature's own short line by its name, null where the texts are (utils/featureLines.ts). */
  shorts?: Record<string, string> | null;
}

export interface LibrarySubclass {
  name: string;
  /** The class it belongs to, as the library's rows say it: two classes may have a subclass of one name. */
  className?: string;
  source: string;
  progression: SubclassProgression;
  featureTexts?: Record<string, string> | null;
  /** A feature's own short line by its name, null where the texts are (utils/featureLines.ts). */
  shorts?: Record<string, string> | null;
}

export interface LevelUpChoices {
  /** The class gaining the level: the character's own or a new one (multiclassing). */
  cls: LibraryClass;
  /** The subclass chosen now, or the one the class has. */
  subclass?: LibrarySubclass;
  /** The hit die as rolled, or the class's fixed value. */
  hp: { roll: number } | 'average';
  /** An ability score improvement: +2 to one or +1 to two. */
  asi?: Partial<Record<Ability, number>>;
  /** A feat in place of the improvement, as a feature, and the score it raises. */
  feat?: { name: string; /** Its book, for the feature's origin. */ source?: string; description?: string; uses?: FeatureUses; asi?: Partial<Record<Ability, number>> };
  /** The campaign's Optional features rule (rules/optionalRules.ts); off where absent, and then nothing below counts. */
  optionalFeaturesOn?: boolean;
  /** The optional features taken now, by name (optionalFeatureOffers). */
  optionalFeatures?: string[];
  /** Spells learned or added, the levelled class's; `ability` for one a feat gives, which is no class's (pickedLesson). */
  spells?: Array<{ name: string; level: number; ability?: AbilityKey; alwaysPrepared?: boolean; prepared?: boolean; ritual?: boolean; concentration?: boolean; librarySpellId?: string; description?: string }>;
  /** One known spell given up for another (replaceableSpells); `index` and `name` say which row. */
  replaceSpell?: { index: number; name: string; spell: NonNullable<LevelUpChoices['spells']>[number] };
  /** The class list chosen for a lesson that offers several, by the feature's name. */
  lists?: Record<string, string>;
  /**
   * The character's classes before this level, as the player confirmed them
   * (proposeClassSplit), for a sheet that records none; its own `classes`
   * otherwise. Their levels add up to the sheet's level.
   */
  classes?: FifthEditionClassLevel[];
  /** Every class the character has, for the spell slots of a multiclass; the levelled one may be left out. */
  library?: LibraryClass[];
  /** The subclasses the character has, for their features beyond the level each was chosen at and their casting (a third caster, also beside another class); the library's rows by name. */
  subclasses?: LibrarySubclass[];
  /** When, for the entry; now by default. */
  at?: Date;
  /** The campaign's edition, for the slot rules ("2014" or "2024"); 2014 where absent. */
  edition?: string;
  /** The instance's feature mappings (rules/effects/resync.ts), read before the SRD table; the SRD table alone where absent. */
  mappings?: MappingRow[];
  /**
   * The player's picks for the proficiencies and expertise this level's features give, by offer id
   * (utils/profGrants.ts; the offers come from prepareLevelUpWithOffers). Fixed grants need none; a pick not made grants nothing.
   */
  grantPicks?: GrantPicks;
  /** Earlier subclass features offered late (subclassFeaturesGained) that the player left out, by name. */
  declined?: string[];
  /** The campaign's spell library, read for the always-prepared spells a feature gives (alwaysPreparedSpells): their level, ritual and concentration. */
  spellLibrary?: AlwaysSpellSource[];
}

/** What the level-up reads of a library spell for an always-prepared row. */
export interface AlwaysSpellSource { id?: string; name: string; level: number; ritual?: boolean; concentration?: boolean; classes?: readonly string[] | null }

export const ASI_FEATURE = 'Ability Score Improvement';
/** A score raised by `n`: capped at 20, never lowering one already above it. */
export const raisedScore = (was: number, n: number) => Math.max(was, Math.min(20, was + n));
export const MAX_LEVEL = 20;
/** The most level-ups the sheet keeps, one per level. */
export const MAX_LEVEL_UPS = 20;

/**
 * The slots the classes give, in their pools (rules/fifthEdition.ts
 * spellSlotPools): the Spellcasting feature's, Pact Magic's apart, and the
 * Mystic Arcanum levels. A class the library does not know counts as none.
 */
export function spellSlotsFor(
  classes: FifthEditionClassLevel[], progressionOf: (name: string) => ClassProgression | undefined, edition?: string,
): SpellSlotPools {
  const pools = spellSlotPools(classes.map((c) => ({ kind: progressionOf(c.name)?.casterKind ?? 'none', level: c.level })), slotEditionOf(edition));
  // The library's own pact column wins where it has one (a homebrew pact class's); the SRD warlock's is the same table.
  const own = classes.map((c) => progressionOf(c.name)?.levels[c.level - 1]?.pactSlots).find((p) => p);
  return own && pools.pact ? { ...pools, pact: { total: own.count, level: own.level } } : pools;
}

/** The fixed hit point value a level gives: the die's average rounded up (SRD 5.1, "Leveling Up"). */
export const averageHitDie = (hitDie: number) => Math.floor(hitDie / 2) + 1;

/**
 * The text a level-up writes into the sheet for a feature: the library's,
 * or, for an imported book's class or subclass, a pointer to the library.
 * A sheet is read by its player whatever the campaign's player-text switch
 * says, and the GM who levels it up reads imported texts, so copying them
 * would hand them on; the library holds them back by that switch
 * (backend services/libraryText.ts), now and after it is turned off.
 */
export function featureDescription(row: LibraryClass | LibrarySubclass, name: string): string | undefined {
  if (row.source.startsWith(IMPORTED_SPELL_PREFIX)) return `See ${row.name} in the class library.`;
  return featureText(row.featureTexts, name);
}

/** A feature's text by name, "Song of Rest (d6)" finding "Song of Rest", "Relentless" finding "Relentless Rage". */
export function featureText(texts: Record<string, string> | null | undefined, name: string): string | undefined {
  if (!texts) return undefined;
  const base = name.replace(/\s*\(.*\)\s*$/, '').trim().toLowerCase();
  const headings = Object.keys(texts);
  const hit = headings.find((h) => h.toLowerCase() === base)
    ?? headings.find((h) => base.startsWith(h.toLowerCase()) || h.toLowerCase().startsWith(base));
  return hit === undefined ? undefined : texts[hit];
}

/** A sheet without a confirmed class split, or one whose levels do not add up to the sheet's level. */
export class ClassSplitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ClassSplitError';
  }
}

/**
 * The classes a level-up builds on: `confirmed` (LevelUpChoices.classes),
 * else the sheet's own. Never guessed from the class text, which may name a
 * homebrew class, another language's or several; a character with levels and
 * neither throws a ClassSplitError, for the player to confirm a split first.
 */
export function sheetClasses(sheet: FifthEditionCharacterData, confirmed?: FifthEditionClassLevel[]): FifthEditionClassLevel[] {
  const classes = confirmed && confirmed.length > 0 ? confirmed : sheet.classes ?? [];
  if (sheet.level > 0 && classes.length === 0) throw new ClassSplitError('Confirm the character\'s classes before levelling up.');
  const total = classes.reduce((sum, c) => sum + c.level, 0);
  if (classes.length > 0 && (total !== sheet.level || classes.some((c) => !Number.isInteger(c.level) || c.level < 1 || !c.name.trim()))) {
    throw new ClassSplitError(`The classes' levels add up to ${total}, the character's level is ${sheet.level}.`);
  }
  return classes;
}

/**
 * A class split read from the sheet's class text, for the player to confirm
 * before it is written as `classes`: "Fighter 5 / Wizard 3", "Fighter 5" or
 * "Fighter" (at the sheet's level). A name the library has is written as the
 * library writes it; any other stays as written, a free entry, and is listed
 * in `unmatched`. A part without a level gets 0, for the player to fill in.
 */
export function proposeClassSplit(sheet: FifthEditionCharacterData, library: LibraryClass[]): {
  classes: FifthEditionClassLevel[];
  unmatched: string[];
  /** Whether the levels add up to the sheet's level, so the split can be confirmed as it is. */
  complete: boolean;
} {
  const parts = sheet.classes?.length
    ? sheet.classes.map((c) => ({ ...c }))
    : (sheet.class ?? '').split(/[/,;]|\s+&\s+/).map((part) => part.trim()).filter(Boolean).map((part, _, all) => {
      const m = /^(.*?)\s*(\d+)$/.exec(part);
      return { name: (m ? m[1] : part).trim(), level: m ? Number(m[2]) : all.length === 1 ? sheet.level : 0 };
    });
  const unmatched: string[] = [];
  const classes = parts.map((c) => {
    const known = library.find((l) => sameName(l.name, c.name));
    if (!known) unmatched.push(c.name);
    return { ...c, name: known?.name ?? c.name };
  });
  const total = classes.reduce((sum, c) => sum + c.level, 0);
  return { classes, unmatched, complete: classes.length > 0 && total === sheet.level && classes.every((c) => c.level > 0) };
}

/**
 * The class as its subclass makes it cast: a class with no casting of its own
 * (Fighter, Rogue) takes the subclass's caster kind, ability and spell counts,
 * so slots, spells known and the highest spell level follow the same tables as
 * any class's. A class that casts is returned as it is.
 */
export function withSubclassCasting(cls: LibraryClass, subclass?: LibrarySubclass): LibraryClass {
  const casting = subclass?.progression.spellcasting;
  if (!casting || cls.progression.casterKind !== 'none' || casting.casterKind === 'none') return cls;
  return {
    ...cls,
    progression: {
      ...cls.progression,
      casterKind: casting.casterKind,
      ...(casting.spellcastingAbility && { spellcastingAbility: casting.spellcastingAbility }),
      ...(casting.spellSchools && { spellSchools: casting.spellSchools }),
      levels: cls.progression.levels.map((row, i) => ({ ...row, ...casting.levels?.[i] })),
    },
  };
}

/** The row of a class's subclass by its name, never another class's of the same name. */
const subclassRow = (rows: readonly LibrarySubclass[] | undefined, className: string, name: string | undefined): LibrarySubclass | undefined =>
  (name ? rows?.find((s) => sameName(s.name, name) && (!s.className || sameName(s.className, className))) : undefined);

/**
 * Of the books' rows of a subclass a character holds, the one it was built with: the book its features name. An older sheet names
 * none: then the row whose features up to `level` the sheet has, and no more. Of several alike the one whose texts the sheet has (a
 * book's are pointers), then the first by source. A switched-off book's (`unlisted`) or another edition's only where the sheet has
 * more of its features, since the level-up writes the book for good.
 */
export function heldSubclassRow<T extends LibrarySubclass & { unlisted?: boolean; otherEdition?: boolean }>(rows: readonly T[], sheet: FifthEditionCharacterData, name: string, level: number): T | undefined {
  const features = collectSheetFeatures(sheet);
  const source = features.find((f) => f.origin?.kind === 'subclass' && sameName(f.origin.owner, name) && f.origin.source)?.origin?.source;
  const named = source ? rows.find((r) => r.source === source) : undefined;
  if (named) return named;
  const described = new Map(features.map((f) => [baseFeatureName(f.name), f.description]));
  const ranked = rows.map((row) => {
    const due = row.progression.features.filter((f) => f.level <= level).map((f) => baseFeatureName(f.name));
    const found = due.filter((f) => described.has(f));
    const texts = found.filter((f) => described.get(f)?.trim() && !!parseFeaturePointer(described.get(f)) === !!row.source.startsWith(IMPORTED_SPELL_PREFIX)).length;
    return { row, late: (row.unlisted ? 2 : 0) + (row.otherEdition ? 1 : 0), found: found.length, fit: 2 * found.length - due.length, texts };
  }).sort((a, b) => a.late - b.late || b.fit - a.fit || b.texts - a.texts || (a.row.source < b.row.source ? -1 : 1));
  return ranked.reduce((best, r) => (r.late > best.late && (r.found > best.found || (r.found === best.found && r.texts > best.texts)) ? r : best), ranked[0])?.row;
}

/** The choices with the subclass the levelled class has already, by its row in `subclasses`, where none is chosen now: its features come at later levels too. */
function withHeldSubclass(sheet: FifthEditionCharacterData, choices: LevelUpChoices): LevelUpChoices {
  const held = choices.subclass ? undefined : sheetClasses(sheet, choices.classes).find((c) => sameName(c.name, choices.cls.name))?.subclass;
  const subclass = subclassRow(choices.subclasses, choices.cls.name, held);
  // By the name the sheet has: its class's level is found by it.
  return subclass ? { ...choices, subclass: { ...subclass, name: held! } } : choices;
}

/**
 * Whether `className` may be levelled by the campaign's multiclass minimums: always the first class or one held, a new one by its own
 * minimums and those of the classes held, each from its library row, else from the SRD table. The server judges the save the same way.
 */
export function mayTakeClass(sheet: FifthEditionCharacterData, className: string, rules: Pick<TableRules, 'multiclassMinimums'>, library: readonly LibraryClass[], held: readonly FifthEditionClassLevel[] = sheet.classes ?? []): boolean {
  if (held.length === 0 || held.some((c) => sameName(c.name, className))) return true;
  return mayMulticlassInto(rules, className, held.map((c) => c.name), (a) => sheet.stats?.[a]?.score ?? 10, classMinimums(library));
}

/** A class of the sheet with its row's own casting beside it (rules/fifthEdition.ts classCastingOf); without it for a row that states none. */
function withClassCasting(entry: FifthEditionClassLevel, progression: ClassProgression): FifthEditionClassLevel {
  const { casting: _was, ...rest } = entry;
  const casting = classCastingOf(progression);
  return casting ? { ...rest, casting } : rest;
}

/** The sheet's features of a class, by origin; one without an origin may be the class's too. */
const classEntries = (sheet: FifthEditionCharacterData, className: string): FeatureEntry[] =>
  readFeatureEntries(sheet.featuresAndTraits).filter((f) => !f.origin || (f.origin.kind === 'class' && sameName(f.origin.owner, className)));

/** Whether a feature's name is `feature`'s, or an option of it written as an entry of its own ("Fighting Style: Defense"). */
const isFeature = (name: string, feature: string): boolean => {
  const [base, wanted] = [baseFeatureName(name), baseFeatureName(feature)];
  return base === wanted || base.startsWith(`${wanted}:`);
};

/**
 * The optional features the level about to be gained may take: the class row's at that level, while the campaign's rule is on, one the
 * sheet has already or whose replaced feature it does not have left out. Taking one is the player's choice (LevelUpChoices.optionalFeatures).
 */
export function optionalFeatureOffers(sheet: FifthEditionCharacterData, choices: Pick<LevelUpChoices, 'cls' | 'classes' | 'optionalFeaturesOn'>): OptionalFeature[] {
  if (!choices.optionalFeaturesOn) return [];
  const { classLevel, features } = levelPreview(sheet, choices.cls, choices.classes);
  const held = classEntries(sheet, choices.cls.name).map((f) => f.name);
  const has = (name: string, among: readonly string[]) => among.some((n) => baseFeatureName(n) === baseFeatureName(name));
  return (choices.cls.progression.optionalFeatures ?? []).filter((f) => f.level === classLevel && !has(f.name, held) && (!f.replaces || [...held, ...features].some((n) => isFeature(n, f.replaces!))));
}

/** The offers the player took; of two for one feature's place the first. */
function takenOptional(sheet: FifthEditionCharacterData, choices: LevelUpChoices): OptionalFeature[] {
  const places = new Set<string>();
  return optionalFeatureOffers(sheet, choices).filter((f) => {
    if (!choices.optionalFeatures?.some((n) => sameName(n, f.name))) return false;
    const place = f.replaces && baseFeatureName(f.replaces);
    if (place && places.has(place)) return false;
    if (place) places.add(place);
    return true;
  });
}

/** levelPreview with the optional features taken among its features, and the replaced ones out. */
function previewWith(sheet: FifthEditionCharacterData, cls: LibraryClass, choices: LevelUpChoices, taken: readonly OptionalFeature[]) {
  const preview = levelPreview(sheet, cls, choices.classes);
  return { ...preview, features: [...preview.features.filter((f) => !taken.some((o) => o.replaces && isFeature(f, o.replaces))), ...taken.map((f) => f.name)] };
}

/** The sheet without the class's features that `taken` replace (a feature's options written as entries of their own, "Name: option", too), and what was taken out, by place. */
function withoutReplaced(sheet: FifthEditionCharacterData, className: string, taken: readonly OptionalFeature[]): { sheet: FifthEditionCharacterData; removed: Array<{ index: number; item: unknown }> } {
  const out = taken.flatMap((f) => (f.replaces ? [f.replaces] : []));
  const list = sheet.featuresAndTraits ?? [];
  const found = !out.length ? [] : list.flatMap((item, index) => {
    const [entry] = classEntries({ ...sheet, featuresAndTraits: [item] }, className);
    const name = entry && out.find((n) => isFeature(entry.name, n));
    return name ? [{ index, item, name, ours: !!entry.origin }] : [];
  });
  // An entry without an origin may be another class's of the same name: it goes only where none says it is this class's.
  const removed = found.filter((r) => r.ours || !found.some((o) => o.ours && o.name === r.name)).map(({ index, item }) => ({ index, item }));
  return removed.length ? { sheet: { ...sheet, featuresAndTraits: list.filter((_, i) => !removed.some((r) => r.index === i)) }, removed } : { sheet, removed };
}

/**
 * The spells a level of the class may give up, each with its place in the list: the known ones, never a cantrip,
 * an always prepared one, a feature's or a warlock's Mystic Arcanum (above 5th level). A row without a class is the
 * class's where the rest of the app says so (rules/spellAbility.ts isSpellOfClass).
 */
export function replaceableSpells(sheet: FifthEditionCharacterData, className: string, classes?: FifthEditionClassLevel[]): Array<{ index: number; spell: FifthEditionSpell }> {
  if (!SPELL_SWAPPERS.has(className.trim().toLowerCase())) return [];
  const held = classes ?? sheet.classes ?? [];
  // A class taken now knows nothing yet: a row without a class is another's.
  if (held.length && !held.some((c) => sameName(c.name, className))) return [];
  const data = classes ? { ...sheet, classes } : sheet;
  const top = sameName(className, 'warlock') ? 5 : 9;
  return (sheet.spellcasting?.spells ?? []).flatMap((spell, index) => (
    spell.level > 0 && spell.level <= top && !spell.alwaysPrepared && isSpellOfClass(data, spell, className) ? [{ index, spell }] : []));
}

/** What the level about to be gained brings, for the assistant's steps; `classes` as LevelUpChoices.classes. */
export function levelPreview(sheet: FifthEditionCharacterData, cls: LibraryClass, classes?: FifthEditionClassLevel[]) {
  const current = sheetClasses(sheet, classes).find((c) => sameName(c.name, cls.name));
  const classLevel = (current?.level ?? 0) + 1;
  const row = cls.progression.levels[classLevel - 1];
  // A feature an optional one took the place of does not come back at a later level ("Extra Attack (2)").
  const replaced = classEntries(sheet, cls.name).flatMap((f) => (f.replaces && f.origin ? [f.replaces] : []));
  return {
    classLevel,
    level: sheet.level + 1,
    features: row?.features.filter((f) => f !== ASI_FEATURE && !replaced.some((r) => isFeature(f, r))) ?? [],
    asi: row?.features.includes(ASI_FEATURE) ?? false,
    subclassDue: !current?.subclass && classLevel >= cls.progression.subclassLevel,
    cantripsKnown: row?.cantripsKnown,
    spellsKnown: row?.spellsKnown,
  };
}

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

export { sheetChanges };

function getPath(root: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((at, key) => (isObject(at) || Array.isArray(at) ? (at as Record<string, unknown>)[key] : undefined), root);
}

/** A copy of root with the path set (undefined removes it); null when a parent is missing. */
function setPath<T>(root: T, path: string, value: unknown): T | null {
  const [key, ...rest] = path.split('.');
  if (!isObject(root) && !Array.isArray(root)) return null;
  const copy: Record<string, unknown> = Array.isArray(root) ? ([...root] as unknown as Record<string, unknown>) : { ...root };
  if (rest.length === 0) {
    if (value === undefined && !Array.isArray(root)) delete copy[key];
    else copy[key] = value;
    return copy as T;
  }
  const child = setPath(copy[key], rest.join('.'), value);
  if (child === null) return null;
  copy[key] = child;
  return copy as T;
}

// ---------------------------------------------------------------------------
// Level up and undo
// ---------------------------------------------------------------------------

/**
 * The spellcasting with spells added as rows, the class's (`className`) with its `ability` where the SRD does not say
 * it. Without a class a cantrip goes to the list of names, unless it has a description or an ability, which a name cannot carry.
 */
export function addSpells(spellcasting: FifthEditionSpellcasting | undefined, spells: NonNullable<LevelUpChoices['spells']>, className?: string, ability?: AbilityKey): FifthEditionSpellcasting {
  const out = { ...spellcasting };
  const nameOnly = (s: (typeof spells)[number]) => s.level === 0 && !className && !s.ability && !s.description?.trim();
  const cantrips = spells.filter(nameOnly).map((s) => s.name.trim());
  if (cantrips.length > 0) out.cantrips = [...(out.cantrips ?? []), ...cantrips];
  const rows = spells.filter((s) => !nameOnly(s)).map((s) => ({
    level: s.level, name: s.name, prepared: s.prepared ?? false, ritual: s.ritual ?? false, concentration: s.concentration ?? false,
    ...(s.alwaysPrepared && s.level > 0 && { alwaysPrepared: true }),
    ...(s.ability ? { ability: s.ability } : { ...(className && { class: className }), ...(ability && { ability }) }),
    ...(s.description?.trim() ? { description: s.description.trim() } : {}),
    ...(s.librarySpellId ? { librarySpellId: s.librarySpellId } : {}),
  }));
  if (rows.length > 0) out.spells = [...(out.spells ?? []), ...rows];
  return out;
}

export interface LevelUpResult {
  sheet: FifthEditionCharacterData;
  entry: LevelUpEntry;
}

/**
 * A level-up worked out but not applied: the history entry, holding the
 * choices made and every field's change. Plain JSON, so it can wait (for a
 * GM's approval, say) and be applied later as it is, by applyLevelUp.
 */
export type PendingLevelUp = LevelUpEntry;

/**
 * The subclass's features a level brings: all up to it when the subclass is chosen now, else the level's own, and with them
 * an earlier one that gives spells and that the sheet does not list (a character made before the library named it: Domain
 * Spells), so that its spells come with the next level. A line that begins with its name counts as listed, and the
 * player may leave one out (LevelUpChoices.declined).
 */
export function subclassFeaturesGained<F extends { level: number; name: string }>(
  sheet: FifthEditionCharacterData, subclass: { name: string; progression: { features: F[] } }, classLevel: number, held: boolean, mappings: readonly MappingRow[] = [],
): F[] {
  const listed = readFeatureEntries(sheet.featuresAndTraits).map((f) => baseFeatureName(f.name));
  // The name ends at a word: "Domain Spellsword" is not "Domain Spells".
  const begins = (line: string, name: string) => line.startsWith(name) && !/[\p{L}\p{N}]/u.test(line.charAt(name.length));
  const missing = (f: F) => !listed.some((line) => begins(line, baseFeatureName(f.name))) && !!resolveMapping({ kind: 'subclass', owner: subclass.name }, f.name, mappings)?.mapping.alwaysSpells;
  return subclass.progression.features.filter((f) => (held ? f.level === classLevel || (f.level < classLevel && missing(f)) : f.level <= classLevel));
}

/** The features this level gains with where each comes from: the class's, the subclass's (subclassFeaturesGained), a feat. */
function gainedFeatures(sheet: FifthEditionCharacterData, choices: LevelUpChoices, preview: ReturnType<typeof levelPreview>, className: string, subclassHeld: boolean) {
  const subclassFeatures = (choices.subclass ? subclassFeaturesGained(sheet, choices.subclass, preview.classLevel, subclassHeld, choices.mappings ?? []) : [])
    .filter((f) => !(f.level < preview.classLevel && subclassHeld && choices.declined?.includes(f.name)));
  return {
    subclassFeatures,
    origins: [
      ...preview.features.map((name) => ({ name, origin: { kind: 'class' as const, owner: className, level: preview.classLevel } })),
      ...subclassFeatures.map((f) => ({ name: f.name, origin: { kind: 'subclass' as const, owner: choices.subclass!.name, level: f.level, source: choices.subclass!.source } })),
      ...(choices.feat ? [{ name: choices.feat.name.trim(), origin: { kind: 'feat' as const, owner: choices.feat.name.trim(), ...(choices.feat.source && { source: choices.feat.source }) } }] : []),
    ] as Array<{ name: string; origin: FeatureOrigin }>,
  };
}

/** Spells a feature gained at this level lets the character learn (a mapping's `learn`), with the feature's name; `ability`: the mapping's, else a feat's, that of the class it takes them from. */
export interface LearnOffer extends LearnSpells { feature: string; pick?: LearnSpells['pick'] & { /** A castable pick that is no part of Spells Known (College of Lore): it comes on top, and is said so. */ onTop?: true }; ability?: AbilityKey; /** The mapping names the ability, not the class list. */ named?: boolean }

/** The learn offers of features with where they come from; a feat's or a species' pick from a class's list is cast with that class's ability. */
export function offersOf(features: ReadonlyArray<{ name: string; origin: FeatureOrigin }>, mappings: readonly MappingRow[]): LearnOffer[] {
  return features.flatMap(({ name, origin }) => {
    const learn = resolveMapping(origin, name, mappings)?.mapping.learn;
    if (!learn) return [];
    const ofList = (origin.kind === 'feat' || origin.kind === 'species') && learn.pick?.list;
    const ability = learn.ability ?? (ofList ? classSpellAbility(ofList) : undefined);
    return [{ feature: name, ...learn, ...(ability && { ability }), ...(learn.ability && { named: true }) }];
  });
}

/** The ability a class's spells are cast with where the SRD table lacks the class: the library's word, kept on each row. */
export const rowSpellAbility = (className: string, prog: Pick<ClassProgression, 'spellcastingAbility'>): AbilityKey | undefined =>
  (classSpellAbility(className) ? undefined : sheetSpellAbility({ spellcasting: { ability: prog.spellcastingAbility } }));

/** "Bonus Cantrip: add 1 cantrip, from the Druid list". */
export function offerLine(feature: string, pick: { count: number; level: number; list?: string; withinKnown?: true; onTop?: true }): string {
  const what = pick.level === 0 ? (pick.count === 1 ? 'cantrip' : 'cantrips') : `${pick.count === 1 ? 'spell' : 'spells'} up to ${levelInWords(pick.level).toLowerCase()}`;
  return `${feature}: add ${pick.count} ${what}${pick.list ? `, from the ${pick.list[0].toUpperCase()}${pick.list.slice(1)} list` : ''}${pick.withinKnown ? ', counted in the spells known' : pick.onTop ? ', on top of the spells known' : ''}`;
}

/**
 * What this level's new features let the character learn: bonus cantrips
 * given outright, and spells to pick (count, level, class list), read from the
 * instance's mappings before the SRD table. The level-up gives the cantrips
 * itself; the spell step offers the picks.
 */
export function learnOffers(sheet: FifthEditionCharacterData, chosen: LevelUpChoices): LearnOffer[] {
  const choices = withHeldSubclass(sheet, chosen);
  const { cls } = choices;
  const held = sheetClasses(sheet, choices.classes).find((c) => sameName(c.name, cls.name));
  const preview = previewWith(sheet, cls, choices, takenOptional(sheet, choices));
  const gained = gainedFeatures(sheet, choices, preview, held?.name ?? cls.name, !!held?.subclass);
  return offersOf(gained.origins, choices.mappings ?? []).map((offer) => {
    if (!offer.pick?.castable) return offer;
    // "Of a level you can cast" (Magical Secrets): what the class's own table gives at its new level, not another class's slots.
    const { castable: _castable, ...pick } = offer.pick;
    const top = highestSpellLevelFor({ kind: withSubclassCasting(cls, choices.subclass).progression.casterKind, level: preview.classLevel }, slotEditionOf(choices.edition));
    return { ...offer, pick: { ...pick, level: Math.min(pick.level, top), ...(!pick.withinKnown && { onTop: true as const }) } };
  });
}

/**
 * An offer with several class lists, narrowed to the one the player chose (the first until then); a feat's or a
 * species' (`listAbility`) is then cast with that class's ability unless the mapping names one.
 */
export function offerFromList(offer: LearnOffer, chosen: string | undefined, listAbility: boolean): LearnOffer {
  const lists = offer.pick?.lists;
  if (!lists || offer.pick!.list) return offer;
  const list = chosen ?? lists[0];
  const ability = offer.ability ?? (listAbility ? classSpellAbility(list) : undefined);
  return { ...offer, pick: { ...offer.pick!, list }, ...(ability && { ability }) };
}

/**
 * The lesson a spell picked at level-up counts for: the first that covers it and has `room` among the spells picked
 * (`picked`), else the first that covers it. Only a spell within a lesson's count takes its ability; a spell on the
 * levelled class's own list (`own`) stays the class's, unless the mapping names the ability.
 */
export function pickedLesson(
  offers: readonly LearnOffer[], spell: { level: number; classes?: readonly string[] }, own?: string, picked: ReadonlyArray<{ lesson?: string }> = [],
): { feature: string; room: boolean; ability?: AbilityKey; alwaysPrepared?: true } | undefined {
  const on = (name: string) => !!spell.classes?.some((c) => sameName(c, name));
  const mine = !!own && on(own);
  const covering = offers.filter((o) => o.pick && spell.level <= o.pick.level && (!o.pick.list || on(o.pick.list)) && (!mine || o.named));
  const open = covering.find((o) => picked.filter((s) => s.lesson === o.feature).length < o.pick!.count);
  const lesson = open ?? covering[0];
  return lesson && { feature: lesson.feature, room: !!open, ...(open?.ability && { ability: open.ability }), ...(open?.pick?.alwaysPrepared && { alwaysPrepared: true as const }) };
}

/** The picks that stand on top of the class's own number: those a lesson took, and one on the class's own list that a lesson with room covers (Bonus Cantrip). */
export function picksOnTop<T extends { level: number; lesson?: string }>(offers: readonly LearnOffer[], picked: readonly T[], classesOf: (pick: T) => readonly string[] | undefined): Set<T> {
  const free = offers.filter((o) => !o.pick?.withinKnown);
  const taken: Array<{ lesson?: string }> = picked.filter((s) => s.lesson);
  return new Set(picked.filter((s) => {
    if (s.lesson) return free.some((o) => o.feature === s.lesson);
    const lesson = pickedLesson(free, { level: s.level, classes: classesOf(s) }, undefined, taken);
    if (lesson?.room) taken.push({ lesson: lesson.feature });
    return !!lesson?.room;
  }));
}

/**
 * What a picked spell takes from its lesson (pickedLesson): only from one with room left. Past a lesson's count the spell is
 * the class's own, and held to the class's limits (its schools).
 */
export const fromLesson = (lesson: ReturnType<typeof pickedLesson>) => (lesson?.room
  ? { lesson: lesson.feature, ...(lesson.ability && { ability: lesson.ability }), ...(lesson.alwaysPrepared && { alwaysPrepared: true }) }
  : {});

/**
 * The always-prepared spells (a mapping's `alwaysSpells`: Domain Spells, Oath
 * Spells) of the levelled class's features as listed, its own or its
 * subclass's by their origin, for every group up to the class's level: spell
 * rows marked `alwaysPrepared`, the class's. A spell's level, ritual and
 * concentration come from the library where it has the name; otherwise the
 * level is the highest the class's own table gives at the group's level.
 */
export function alwaysPreparedSpells(
  features: readonly unknown[],
  cls: { name: string; subclass?: string; level: number; casterKind: CasterKind; ability?: AbilityKey },
  rows: readonly MappingRow[],
  library: readonly AlwaysSpellSource[] = [],
  edition?: string,
): FifthEditionSpell[] {
  const out: FifthEditionSpell[] = [];
  const seen = new Set<string>();
  for (const f of features) {
    if (!isObject(f) || typeof f.name !== 'string') continue;
    const origin = readFeatureOrigin(f.origin);
    const ours = origin && ((origin.kind === 'class' && sameName(origin.owner, cls.name)) || (origin.kind === 'subclass' && !!cls.subclass && sameName(origin.owner, cls.subclass)));
    if (!ours) continue;
    const resolved = resolveMapping(origin, f.name, rows);
    const chosen = (/\(([^()]*)\)\W*$/.exec(f.name)?.[1] ?? '').split(',').map((part) => part.trim().toLowerCase());
    for (const group of resolved?.mapping.alwaysSpells ?? []) {
      if (group.level > cls.level) continue;
      // A group of one option of the feature's choice (a land's Circle Spells): only while its entry names that option.
      if (group.option && !chosen.includes(group.option.trim().toLowerCase())) continue;
      const tableLevel = Math.max(1, highestSpellLevelFor({ kind: cls.casterKind, level: group.level }, slotEditionOf(edition)));
      for (const name of group.spells) {
        const key = name.trim().toLowerCase();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        const lib = library.find((s) => sameName(s.name, name));
        out.push({
          level: lib?.level ?? group.spellLevel ?? tableLevel, name: lib?.name ?? name.trim(), prepared: false, alwaysPrepared: true,
          ritual: lib?.ritual ?? false, concentration: lib?.concentration ?? false, class: cls.name,
          ...(cls.ability ? { ability: cls.ability } : {}),
          ...(lib?.id ? { librarySpellId: lib.id } : {}),
          ...(group.option ? { fromChoice: { feature: `${origin.kind}:${origin.owner}:${mappingName(f.name)}`.toLowerCase(), option: group.option.trim().toLowerCase() } } : {}),
        });
      }
    }
  }
  return out;
}

/**
 * One level up in `choices.cls`, as a pending level-up for `sheet`. Throws a
 * ClassSplitError without a confirmed class split (sheetClasses), and throws at
 * level 20, or for an ability improvement that is not +2 to one score or +1
 * to two.
 */
export function prepareLevelUp(sheet: FifthEditionCharacterData, choices: LevelUpChoices): PendingLevelUp {
  return prepareLevelUpWithOffers(sheet, choices).entry;
}

/** One part of a level's hit points, as the assistant adds them up: the die, Constitution, or what a feature gives, by its name. */
export interface HpPart { kind: 'die' | 'con' | 'conRaised' | 'feature'; name: string; amount: number }

/** prepareLevelUp, and the choices this level's features offer for proficiencies and expertise (profGrants.ts), with what `choices.grantPicks` chose. */
export function prepareLevelUpWithOffers(stored: FifthEditionCharacterData, chosen: LevelUpChoices): { entry: PendingLevelUp; offers: GrantOffer[]; hpParts: HpPart[] } {
  if (stored.level >= MAX_LEVEL) throw new Error(`A character's level is at most ${MAX_LEVEL}.`);
  const choices = withHeldSubclass(stored, chosen);
  // The optional features taken; a feature one replaces is gone before anything is worked out.
  const optional = takenOptional(stored, choices);
  const { sheet, removed } = withoutReplaced(stored, choices.cls.name, optional);
  // A subclass that casts where its class does not (a third caster) makes the class a caster: the one chosen now, or the one the sheet has.
  const cls = withSubclassCasting(choices.cls, choices.subclass);
  const prog = cls.progression;
  const preview = previewWith(sheet, cls, choices, optional);
  const out: FifthEditionCharacterData = { ...sheet, level: preview.level, proficiencyBonus: proficiencyBonusForLevel(preview.level) };

  // Classes and the text the sheet shows.
  const before = sheetClasses(sheet, choices.classes);
  const existing = before.find((c) => sameName(c.name, cls.name));
  const subclassName = existing?.subclass ?? choices.subclass?.name;
  const levelled = { name: existing?.name ?? cls.name, level: preview.classLevel, ...(subclassName ? { subclass: subclassName } : {}) };
  out.classes = existing ? before.map((c) => (c === existing ? levelled : c)) : [...before, levelled];
  out.class = out.classes.length === 1 ? (existing && sheet.class?.trim() ? sheet.class : levelled.name) : out.classes.map((c) => `${c.name} ${c.level}`).join(' / ');

  // Ability scores, capped at 20.
  const asi = Object.entries(choices.asi ?? {}).filter(([, n]) => n);
  const points = asi.reduce((sum, [, n]) => sum + (n ?? 0), 0);
  if (asi.length > 0 && (points !== 2 || asi.length > 2 || asi.some(([, n]) => !Number.isInteger(n) || n! < 1))) {
    throw new Error('An ability score improvement is +2 to one score or +1 to two.');
  }
  // Each raise is noted among the score's parts with what gives it (rules/scoreParts.ts).
  const raise = (ability: Ability, score: number, from: Omit<ScoreBonus, 'amount' | 'level'>) => {
    const was = out.stats[ability].score;
    if (score === was) return;
    out.scoreParts = withScoreBonus(out.scoreParts, ability, was, { ...from, amount: score - was, level: preview.level });
    out.stats = { ...out.stats, [ability]: { score, modifier: abilityModifier(score) } };
  };
  const source = `${levelled.name} ${preview.classLevel}`;
  for (const [ability, n] of asi as Array<[Ability, number]>) raise(ability, raisedScore(out.stats[ability].score, n), { kind: 'improvement', source, what: ASI_FEATURE });
  for (const [ability, n] of Object.entries(choices.feat?.asi ?? {}) as Array<[Ability, number]>) {
    raise(ability, raisedScore(out.stats[ability].score, n), { kind: 'feat', source: choices.feat!.name.trim(), what: 'Feat' });
  }

  // What a feature the new level gives raises, once, as the level is taken (Primal Champion): the sheet's scores
  // with the new level against without it, up to 24 or the score where it is higher already.
  // One replaced at this level raises nothing: its replacement, not on the sheet yet, says so.
  const instead = optional.flatMap(({ name, replaces }) => (replaces ? [{ name, description: '', replaces, origin: { kind: 'class' as const, owner: levelled.name, level: preview.classLevel } }] : []));
  const taken = instead.length > 0 ? { ...out, featuresAndTraits: [...(out.featuresAndTraits ?? []), ...instead] } : out;
  const [modsNow, modsBefore] = [sheetModifiers(taken), sheetModifiers(sheet)];
  const featureRaises = (Object.keys(ABILITY_LABELS) as AbilityKey[]).flatMap((key) => {
    const gain = abilityScoreBonus(taken, key, modsNow) - abilityScoreBonus(sheet, key, modsBefore);
    const by = modsNow.find((mod) => abilityScoreBonus(taken, key, [mod]) > 0)?.source.name;
    return gain > 0 ? [[ABILITY_LABELS[key].toLowerCase() as Ability, gain, by] as const] : [];
  });
  for (const [ability, gain, by] of featureRaises) {
    const { score } = out.stats[ability];
    raise(ability, Math.max(score, Math.min(24, score + gain)), { kind: 'feature', source, ...(by && { what: by }) });
  }

  // Hit points: the die or its average plus Constitution, and the whole level
  // count again for a Constitution modifier the improvement raised.
  const conBefore = sheet.stats.constitution.modifier;
  const conAfter = out.stats.constitution.modifier;
  const die = choices.hp === 'average' ? averageHitDie(prog.hitDie) : choices.hp.roll;
  if (choices.hp !== 'average' && (!Number.isInteger(die) || die < 1 || die > prog.hitDie)) throw new Error(`A d${prog.hitDie} rolls 1 to ${prog.hitDie}.`);
  // A dead character's maximum grows; the level does not bring it back (rules/hitPoints.ts sheetIsDead).
  const dead = sheetIsDead(sheet);
  let hpGain = die + conBefore + (conAfter - conBefore) * preview.level;
  if (sheet.hp) {
    out.hp = { ...sheet.hp, maximum: Math.max(1, sheet.hp.maximum + hpGain), current: sheet.hp.current + (dead ? 0 : hpGain) };
  }

  // A hit die: the class's pool grows by one, or a new class starts one.
  const pools = sheet.hitDice ?? [];
  // A lone class's lone pool is its own, whatever the sheet calls it ("Druide" confirmed as Druid).
  const lonePool = existing && before.length === 1 && pools.length === 1 ? 0 : -1;
  const pool = Math.max(pools.findIndex((hd) => sameName(hd.class, cls.name)), lonePool);
  if (pool >= 0) {
    const hd = pools[pool];
    const maximum = (hitDiceMaximum(hd) ?? existing?.level ?? 0) + 1;
    out.hitDice = pools.map((p, i) => (i === pool ? { ...hd, maximum, remaining: hd.remaining + 1 } : p));
  } else {
    out.hitDice = [...pools, { class: cls.name, die: `d${prog.hitDie}`, maximum: 1, remaining: 1 }];
  }

  // Features: the class's at its new level, the subclass's at it (all up to it, when chosen now), a feat.
  const gained = gainedFeatures(sheet, choices, preview, levelled.name, !!existing?.subclass);
  // "If you already have the Unarmored Defense feature, you can't gain it again from another class" (SRD 5.1, Multiclassing).
  const isUnarmored = (name: string) => baseFeatureName(name) === 'unarmored defense';
  const hasUnarmored = !!unarmoredDefenseClass(sheet) || (sheet.featuresAndTraits ?? []).some((f) => isUnarmored(typeof f === 'string' ? f : f.name));
  const isNew = (name: string) => !(hasUnarmored && isUnarmored(name));
  const subclassFeatures = gained.subclassFeatures.filter((f) => isNew(f.name));
  // Trimmed as the editor saves them (utils/featureEntries.ts), so undo still finds them as written.
  const feature = (name: string, description: string | undefined) => ({ name: name.trim(), description: (description ?? '').trim() });
  const newFeatures = [
    ...preview.features.filter(isNew).map((name) => {
      const replaces = optional.find((o) => o.name === name)?.replaces;
      return { ...feature(name, featureDescription(cls, name)), ...(replaces && { replaces }) };
    }),
    ...subclassFeatures.map((f) => ({ ...feature(f.name, featureDescription(choices.subclass!, f.name)), ...(f.listSpells && { listSpells: f.listSpells }) })),
    ...(choices.feat ? [{ ...feature(choices.feat.name, choices.feat.description), uses: choices.feat.uses }] : []),
  ];
  // Known features counted (utils/featureUses.ts), and the counts of those already there following the level.
  const usesAt = (classLevel: number, charismaModifier: number) => ({ className: cls.name, classLevel, columns: prog.levels[classLevel - 1]?.columns, charismaModifier });
  const counted = addFeaturesWithUses(sheet.featuresAndTraits ?? [], newFeatures,
    usesAt(preview.classLevel - 1, sheet.stats.charisma.modifier), usesAt(preview.classLevel, out.stats.charisma.modifier));
  // The new ones (appended in order) carry where they came from and their mapping's blocks, computed (rules/effects/resync.ts).
  const origins = gained.origins.filter((o) => o.origin.kind === 'feat' || isNew(o.name)).map((o) => o.origin);
  const kept = (sheet.featuresAndTraits ?? []).length;
  const features = counted.map((f, i) => (i < kept ? recountedUses(f, choices.mappings ?? [], out, counted.slice(0, i)) : typeof f !== 'object' ? f : mappedEntry(f as FeatureEntry, origins[i - kept], choices.mappings ?? [], out, counted.slice(0, i))));
  if (!equal(features, sheet.featuresAndTraits ?? [])) out.featuresAndTraits = features;

  // What the sheet's features add to each level taken (Draconic Resilience, Dwarven Toughness), counting the features just added.
  const listed = { ...out, featuresAndTraits: features };
  // By the name of what gives it, so that the assistant can say where each point comes from.
  const bonusesOf = (data: FifthEditionCharacterData) => sheetModifiers(data).reduce((by, mod) => {
    const amount = hpMaxPerLevelBonus(data, [mod], cls.name);
    return amount ? by.set(mod.source.name, (by.get(mod.source.name) ?? 0) + amount) : by;
  }, new Map<string, number>());
  const bonuses = bonusesOf(listed);
  // A feat taken now counts for the levels held before it too (the last entry listed is the feat's).
  if (choices.feat) {
    const without = bonusesOf({ ...listed, featuresAndTraits: features.slice(0, -1) });
    for (const [name, amount] of bonuses) bonuses.set(name, amount + (amount - (without.get(name) ?? 0)) * (preview.level - 1));
  }
  const perLevel = [...bonuses.values()].reduce((sum, n) => sum + n, 0);
  const hpParts: HpPart[] = [
    { kind: 'die', name: `d${prog.hitDie}`, amount: die },
    { kind: 'con', name: 'CON modifier', amount: conBefore },
    ...(conAfter !== conBefore ? [{ kind: 'conRaised' as const, name: 'Constitution raised', amount: (conAfter - conBefore) * preview.level }] : []),
    ...[...bonuses].map(([name, amount]) => ({ kind: 'feature' as const, name, amount })),
  ];
  if (perLevel > 0) {
    hpGain += perLevel;
    if (out.hp) out.hp = { ...out.hp, maximum: out.hp.maximum + perLevel, current: out.hp.current + (dead ? 0 : perLevel) };
  }

  // Spell slots and spells. Slots the player typed (`slotsMode` manual) are left as they are.
  const library = choices.library ?? [];
  // Another class of the character casts by its own subclass too, where the caller gives it (`subclasses`).
  const progressionOf = (name: string) => {
    if (sameName(name, cls.name)) return prog;
    const other = library.find((c) => sameName(c.name, name));
    const subclassName = out.classes?.find((c) => sameName(c.name, name))?.subclass;
    return other && withSubclassCasting(other, subclassRow(choices.subclasses, name, subclassName)).progression;
  };
  // How each class casts by its row, for the readers of the sheet; a class the library does not know keeps what it has.
  out.classes = out.classes.map((c) => { const row = progressionOf(c.name); return row ? withClassCasting(c, row) : c; });
  // Slots only when every class is known: one counted as a non-caster would write too few.
  const slotPools = sheet.slotsMode !== 'manual' && out.classes.every((c) => progressionOf(c.name)) ? spellSlotsFor(out.classes, progressionOf, choices.edition) : null;
  const slots = slotPools?.slots ?? [];
  // Cantrips a new feature gives outright (a mapping's `learn`), unless the sheet knows them or the player chose them.
  const knownCantrips = new Set([
    ...(sheet.spellcasting?.cantrips ?? []), ...(sheet.spellcasting?.spells ?? []).filter((s) => s.level === 0).map((s) => s.name), ...(choices.spells ?? []).map((s) => s.name),
  ].map((n) => n.trim().toLowerCase()));
  // A feat's cantrips beside several class lists are cast with the chosen list's ability, as its picks are.
  const given = new Map(learnOffers(stored, choices)
    .map((o) => offerFromList(o, choices.lists?.[o.feature], !!choices.feat && sameName(o.feature, choices.feat.name)))
    .flatMap((o) => (o.cantrips ?? []).map((name) => [name, o.ability] as const)));
  const spells = [...(choices.spells ?? []), ...[...given].filter(([n]) => !knownCantrips.has(n.trim().toLowerCase())).map(([name, ability]) => ({ name, level: 0, ...(ability && { ability }) }))];
  // Always-prepared spells of the class's features up to its new level (Domain Spells): the class's own row where the sheet or the player's choices have one, else a new one.
  const ability = rowSpellAbility(levelled.name, prog);
  const always = alwaysPreparedSpells(features, { name: levelled.name, subclass: subclassName, level: preview.classLevel, casterKind: prog.casterKind, ability }, choices.mappings ?? [], choices.spellLibrary, choices.edition);
  const swap = choices.replaceSpell;
  const givenUp = swap && replaceableSpells(sheet, levelled.name, choices.classes).find((r) => r.index === swap.index && sameName(r.spell.name, swap.name))?.spell;
  if (swap && !givenUp) throw new Error(`${swap.name} cannot be replaced at this level.`);
  if (slots.some((n) => n > 0) || slotPools?.pact || spells.length > 0 || always.length > 0 || swap) {
    const spellcasting = addSpells(sheet.spellcasting, spells, levelled.name, ability);
    // The new spell takes the old one's row: its class, and the ability it was cast with.
    if (swap && givenUp) {
      const row = addSpells(undefined, [swap.spell], givenUp.class ?? levelled.name, givenUp.ability ?? ability).spells![0];
      spellcasting.spells = spellcasting.spells!.map((s, i) => (i === swap.index ? row : s));
    }
    if (always.length > 0) {
      const lists = (name: string) => choices.spellLibrary?.find((s) => sameName(s.name, name))?.classes ?? undefined;
      spellcasting.spells = withAlwaysPrepared({ ...out, spellcasting }, always, lists) as FifthEditionSpell[];
    }
    const stored = sheet.spellcasting?.slots;
    // A sheet saved before pact slots were kept apart holds them among the others: what was spent of the old pact level beyond the new standard total is pact slots spent, kept spent.
    const legacyPact = !sheet.spellcasting?.pactSlots && slotPools?.pact ? spellSlotsFor(before, progressionOf, choices.edition).pact : null;
    if (slots.some((n) => n > 0) || (slotPools?.pact && stored)) {
      spellcasting.slots = Object.fromEntries(slots.map((table, i) => {
        const key = String(i + 1) as keyof NonNullable<typeof spellcasting.slots>;
        // Slots made from sorcery points stay until the long rest that takes them away.
        const total = table + (spellcasting.createdSlots?.[key as '1'] ?? 0);
        const expended = Math.min(stored?.[key]?.expended ?? 0, total);
        return [key, { total, expended }];
      })) as unknown as NonNullable<typeof spellcasting.slots>;
    }
    if (slotPools?.pact) {
      const legacyKey = legacyPact && (String(legacyPact.level) as keyof NonNullable<typeof stored>);
      const spent = sheet.spellcasting?.pactSlots?.expended
        ?? (legacyKey ? Math.max(0, (stored?.[legacyKey]?.expended ?? 0) - slots[legacyPact!.level - 1]) : 0);
      spellcasting.pactSlots = { ...slotPools.pact, expended: Math.min(spent, slotPools.pact.total) };
    }
    if (!spellcasting.ability && prog.spellcastingAbility && !sheet.spellcasting?.class) {
      spellcasting.class = cls.name;
      spellcasting.ability = prog.spellcastingAbility[0].toUpperCase() + prog.spellcastingAbility.slice(1);
    }
    out.spellcasting = spellcasting;
  }

  // Proficiencies and expertise the new features give, and a new class's first-level subset (SRD "Multiclassing"): added to what the sheet has.
  const multiclass = !existing && before.length > 0 ? multiclassSource(cls.name, choices.mappings ?? [], prog.skillChoices?.from, prog.multiclass?.proficiencies) : undefined;
  // A new class's own first features that give what its multiclass proficiencies gave give it once.
  const byMulticlass = multiclass?.grants.flatMap((g) => g.give ?? []) ?? [];
  const sources = [
    ...(multiclass ? [multiclass] : []),
    ...grantSources(features, choices.mappings ?? [], kept).map((s) => (byMulticlass.length ? { ...s, carried: byMulticlass } : s)),
  ];
  const derived = withStoredTotals(sheet, out);
  // A class held already wrote its row's tools when it was taken: its own feature that gives one again gives no second.
  const carried = { class: existing && prog.proficiencies?.tools ? [prog.proficiencies.tools] : [] };
  const offers = grantOffers(derived, sources, choices.grantPicks, carried);
  const result = applyGrants(derived, sources, choices.grantPicks, carried);
  const records = [
    ...(!existing && before.length > 0 ? [{ id: originId('class', levelled.name, 'origin'), names: [levelled.name] }] : []),
    ...offers.map((o) => ({ id: o.id, names: o.chosen })),
    ...(choices.feat ? [{ id: classFeatId(levelled.name, preview.classLevel), names: [choices.feat.name] }] : []),
  ].filter((p) => p.names.length > 0);
  if (records.length > 0) result.originPicks = withPickRecords(sheet.originPicks, records);
  const entry: LevelUpEntry = {
    at: (choices.at ?? new Date()).toISOString(),
    className: levelled.name,
    classLevel: preview.classLevel,
    level: preview.level,
    ...(choices.hp === 'average' ? {} : { hpRoll: die }),
    hpGain,
    choices: {
      hp: choices.hp === 'average' ? 'average' : 'roll',
      ...(choices.subclass && !existing?.subclass ? { subclass: choices.subclass.name } : {}),
      ...(asi.length > 0 ? { asi: Object.fromEntries(asi) } : {}),
      ...(choices.feat ? { feat: choices.feat.name } : {}),
      ...(spells.length > 0 ? { spells: spells.map((s) => s.name) } : {}),
      ...(swap ? { replacedSpell: { from: swap.name, to: swap.spell.name.trim() } } : {}),
      ...(optional.length > 0 ? { optionalFeatures: optional.map((f) => f.name) } : {}),
    },
    changes: [...(removed.length > 0 ? [{ path: 'featuresAndTraits', removed }] : []), ...levelChanges(sheet, result)],
  };
  return { entry, offers, hpParts };
}

/**
 * The sheet with an entry, all base, for every score the level gives its first part. Made as changes of their own (partsOpened),
 * so that the increase itself is always an entry added to a list: undo finds it wherever it stands, and the server what a level gave.
 */
function withPartsOpened(sheet: FifthEditionCharacterData, result: FifthEditionCharacterData): FifthEditionCharacterData {
  if (!result.scoreParts) return sheet;
  const opened = Object.entries(result.scoreParts).map(([ability, { base }]) => [ability, sheet.scoreParts?.[ability as Ability] ?? { base, bonuses: [] }]);
  return { ...sheet, scoreParts: Object.fromEntries(opened) as FifthEditionCharacterData['scoreParts'] };
}

function partsOpened(sheet: FifthEditionCharacterData, result: FifthEditionCharacterData): LevelUpChange[] {
  const opened = Object.entries(withPartsOpened(sheet, result).scoreParts ?? {}).filter(([ability]) => !sheet.scoreParts?.[ability as Ability]);
  return [
    ...(result.scoreParts && !sheet.scoreParts ? [{ path: 'scoreParts', before: undefined, after: {} }] : []),
    ...opened.map(([ability, entry]) => ({ path: `scoreParts.${ability}`, before: undefined, after: entry })),
  ];
}

/** What a level changed, as its entry records it. */
export const levelChanges = (sheet: FifthEditionCharacterData, result: FifthEditionCharacterData): LevelUpChange[] =>
  [...partsOpened(sheet, result), ...sheetChanges(withPartsOpened(sheet, result), result)];

/** An entry with its spent uses and pool points left out, for matching a feature however many are spent. */
function withoutUsed(value: unknown): unknown {
  if (!isObject(value)) return value;
  const out = { ...value };
  for (const key of ['uses', 'pool'] as const) {
    const block = out[key];
    if (isObject(block)) {
      const { used: _used, ...rest } = block;
      out[key] = rest;
    }
  }
  return out;
}

/**
 * A list with the row `from` made `to`, wherever it stands now: the row as written, else the one of its name. Uses spent
 * meanwhile stay spent on it. Only the fields that differ are written; `clean` is false where one was changed by hand since
 * and is left. Null where the row is gone.
 */
function withRow(list: unknown, index: number, from: unknown, to: unknown): { list: unknown[]; row: unknown; clean: boolean } | null {
  if (!Array.isArray(list)) return null;
  const same = (v: unknown) => equal(withoutUsed(v), withoutUsed(from));
  const as = (test: (v: unknown) => boolean) => (test(list[index]) ? index : list.findIndex(test));
  const written = as(same);
  const at = written >= 0 ? written : as((v) => rowKey(v) === rowKey(from));
  if (at < 0) return null;
  let row: unknown = to;
  let clean = true;
  const now: unknown = list[at];
  if (isObject(now) && isObject(from) && isObject(to)) {
    const next: Record<string, unknown> = { ...now };
    for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
      if (equal(from[key], to[key])) continue;
      if (!equal(withoutUsed({ [key]: now[key] }), withoutUsed({ [key]: from[key] }))) { clean = false; continue; }
      const [value, held] = [to[key], now[key]];
      if (value === undefined) delete next[key];
      else next[key] = isObject(value) && isObject(held) && typeof held.used === 'number'
        ? { ...value, used: typeof value.max === 'number' ? Math.min(held.used, value.max) : held.used } : value;
    }
    row = next;
  } else if (written < 0) return null;
  return { list: list.map((v: unknown, i) => (i === at ? row : v)), row, clean };
}

/** A sheet the level-up no longer fits: a field it writes changed since it was prepared. */
export class StaleLevelUpError extends Error {
  constructor(readonly path: string) {
    super(`The sheet changed since this level-up was prepared (${path}). Prepare it again.`);
    this.name = 'StaleLevelUpError';
  }
}

/** Fields play moves while a level-up waits (damage, a hit die spent): the level-up adds its difference to them. */
const playedField = (path: string) => path === 'hp.current' || /^hitDice\.\d+\.remaining$/.test(path);

/**
 * The sheet with a pending level-up applied and appended to `levelUps`. Only
 * the fields it writes are checked, as undo checks them: current hit points
 * and remaining hit dice get its difference added to what they hold now;
 * any other field it writes must still hold what it held when prepared,
 * else a StaleLevelUpError (another level gained, a score or maximum changed
 * by hand), so nothing is overwritten. The entry records what was written.
 */
export function applyLevelUp(sheet: FifthEditionCharacterData, pending: PendingLevelUp): FifthEditionCharacterData {
  let out: FifthEditionCharacterData = sheet;
  const written: LevelUpChange[] = [];
  for (const change of pending.changes) {
    const current = getPath(out, change.path);
    let applied: LevelUpChange;
    const row = ROW_PATH.exec(change.path);
    if (row && !change.added && !change.removed) {
      const made = withRow(getPath(out, row[1]), Number(row[2]), change.before, change.after);
      const next = made?.clean ? setPath(out, row[1], made.list) : null;
      if (!made || !next) throw new StaleLevelUpError(change.path);
      out = next;
      written.push({ ...change, after: made.row });
      continue;
    }
    if (change.removed) {
      if (!Array.isArray(current)) throw new StaleLevelUpError(change.path);
      const left = [...current];
      // The entry as it is now, with the uses spent meanwhile, is what undo brings back.
      const taken = change.removed.map(({ index, item }) => {
        const at = left.findIndex((v) => equal(withoutUsed(v), withoutUsed(item)));
        if (at < 0) throw new StaleLevelUpError(change.path);
        return { index, item: left.splice(at, 1)[0] as unknown };
      });
      applied = { path: change.path, removed: taken };
      out = setPath(out, change.path, left) ?? out;
    } else if (change.added) {
      if (!Array.isArray(current)) throw new StaleLevelUpError(change.path);
      applied = change;
      out = setPath(out, change.path, [...current, ...change.added]) ?? out;
    } else if (playedField(change.path) && typeof current === 'number' && typeof change.before === 'number' && typeof change.after === 'number') {
      applied = { path: change.path, before: current, after: current + change.after - change.before };
    } else {
      if (!equal(current, change.before)) throw new StaleLevelUpError(change.path);
      applied = change;
    }
    if (!change.added && !change.removed) {
      const next = setPath(out, change.path, applied.after);
      if (!next) throw new StaleLevelUpError(change.path);
      out = next;
    }
    written.push(applied);
  }
  const entry = { ...pending, changes: written };
  return { ...out, levelUps: [...(sheet.levelUps ?? []), entry].slice(-MAX_LEVEL_UPS) };
}

/** prepareLevelUp and applyLevelUp at once, for a level-up that needs no approval. */
export function levelUp(sheet: FifthEditionCharacterData, choices: LevelUpChoices): LevelUpResult {
  const entry = prepareLevelUp(sheet, choices);
  return { sheet: applyLevelUp(sheet, entry), entry };
}

/** A stored total that follows from a score (rules/storedTotals.ts). */
const TOTAL_PATH = /^((savingThrows|skills)\.\w+\.bonus|passivePerception|initiative|spellcasting\.(spellSaveDC|spellAttackBonus))$/;

/**
 * The sheet less the increases its last level gave (`entry`), each score lower by what was taken off it, whatever changed the
 * score since: a typed base, a Tome, a DM's correction. `scores`: the ones done. A sheet without the increase is left to the
 * recorded changes.
 */
function withoutIncreases(sheet: FifthEditionCharacterData, entry: LevelUpEntry): { sheet: FifthEditionCharacterData; scores: Ability[] } {
  const scores: Ability[] = [];
  const parts = { ...sheet.scoreParts };
  const stats = { ...sheet.stats };
  for (const ability of Object.keys(parts) as Ability[]) {
    const gave = entry.changes.filter((c) => c.path === `scoreParts.${ability}.bonuses`).flatMap((c) => (c.added ?? []) as ScoreBonus[]);
    const held = parts[ability]!.bonuses;
    const bonuses = withoutLevelBonuses(held, gave, entry.level);
    if (bonuses.length === held.length) continue;
    const score = Math.max(1, stats[ability].score - bonusSum(held) + bonusSum(bonuses));
    scores.push(ability);
    stats[ability] = { score, modifier: abilityModifier(score) };
    // Parts the level began go with it, unless something was added since.
    const began = entry.changes.some((c) => c.path === `scoreParts.${ability}`);
    if (began && bonuses.length === 0) delete parts[ability];
    else parts[ability] = { base: score - bonusSum(bonuses), bonuses };
  }
  if (scores.length === 0) return { sheet, scores };
  const { scoreParts: _was, ...rest } = sheet;
  return { sheet: { ...rest, stats, ...(Object.keys(parts).length > 0 && { scoreParts: parts }) }, scores };
}

/**
 * The sheet with the last level-up taken back where its fields still hold
 * what it wrote: a field changed by hand since keeps the hand's value, and an
 * appended entry is removed only while it is still there as written. Null
 * when there is none to undo. `kept` lists the paths left as they are. An ability score is lower by the increase the level gave
 * it, also where it changed since (withoutIncreases).
 */
export function undoLastLevelUp(sheet: FifthEditionCharacterData, mappings: readonly MappingRow[] = []): { sheet: FifthEditionCharacterData; kept: string[] } | null {
  const entries = sheet.levelUps ?? [];
  const entry = entries[entries.length - 1];
  if (!entry) return null;
  let out: FifthEditionCharacterData = { ...sheet, levelUps: entries.slice(0, -1) };
  if (out.levelUps!.length === 0) delete out.levelUps;
  const kept: string[] = [];
  const increases = withoutIncreases(out, entry);
  out = increases.sheet;
  const done = (path: string) => (increases.scores.length > 0 && path === 'scoreParts') || increases.scores.some((a) => path.startsWith(`scoreParts.${a}`) || path.startsWith(`stats.${a}.`));
  // Where such a score changed since, the totals that follow from it are worked out from the score as it stands (below).
  const moved = increases.scores.some((a) => entry.changes.some((c) => c.path === `stats.${a}.score` && !equal(c.after, sheet.stats[a].score)));
  const followed: Array<{ path: string; by: number }> = [];
  // Last change first, so a list's entries go before anything after them is put back.
  for (const change of [...entry.changes].reverse()) {
    if (done(change.path)) continue;
    const current = getPath(out, change.path);
    if (moved && TOTAL_PATH.test(change.path) && typeof current === 'number' && typeof change.before === 'number' && typeof change.after === 'number') {
      followed.push({ path: change.path, by: change.before - change.after });
      continue;
    }
    const row = ROW_PATH.exec(change.path);
    if (row && !change.added && !change.removed) {
      const made = withRow(getPath(out, row[1]), Number(row[2]), change.after, change.before);
      if (made) out = setPath(out, row[1], made.list) ?? out;
      if (!made?.clean) kept.push(change.path);
    } else if (change.removed) {
      // Back in the places they had, as far as the list still reaches.
      const list = Array.isArray(current) ? [...current] : [];
      for (const { index, item } of change.removed) list.splice(index, 0, item);
      out = setPath(out, change.path, list) ?? out;
    } else if (change.added) {
      if (!Array.isArray(current)) { kept.push(change.path); continue; }
      const remaining = [...current];
      for (const item of change.added) {
        // A feature whose uses were ticked since is still the one added.
        const at = remaining.findIndex((v) => equal(withoutUsed(v), withoutUsed(item)));
        if (at >= 0) remaining.splice(at, 1);
        else kept.push(change.path);
      }
      out = setPath(out, change.path, remaining) ?? out;
    } else if (equal(current, change.after)) {
      const next = setPath(out, change.path, change.before);
      if (next) out = next;
      else kept.push(change.path);
    } else {
      kept.push(change.path);
    }
  }
  if (moved) {
    // What the level gave a total beside the score (proficiency) goes as recorded: the recorded step less the part the score had in it.
    const recorded = (side: 'before' | 'after') => entry.changes.filter((c) => c.path.startsWith('stats.')).reduce((at, c) => setPath(at, c.path, c[side]) ?? at, sheet);
    const byScore = withStoredTotals(recorded('after'), recorded('before'));
    for (const { path, by } of followed) {
      const now = getPath(sheet, path) as number;
      out = setPath(out, path, now + by - ((getPath(byScore, path) as number) - now)) ?? out;
    }
    // Then every total by what the scores lost now, also one the level itself had left as it was.
    out = withStoredTotals({ ...out, stats: sheet.stats }, out);
  }
  // An option picked since at the level now gone (a land) brought that level's spells too.
  return { sheet: withoutLaterSpells(out, mappings), kept: [...new Set(kept)] };
}

/** The pointer a sheet holds in place of an imported book's feature text ("See Wick Order in the class library."), as `featureDescription` and the builder write it. */
export function parseFeaturePointer(description: string | undefined): { owner: string; library: 'class library' | 'character options' } | null {
  const hit = /^See (.+) in the (class library|character options)\.$/.exec(description?.trim() ?? '');
  return hit ? { owner: hit[1], library: hit[2] as 'class library' | 'character options' } : null;
}
