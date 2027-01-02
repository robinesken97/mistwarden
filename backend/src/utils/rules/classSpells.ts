// Added for Mistwarden on 2027-01-02. Duplicated file: keep frontend/src/utils/rules/classSpells.ts in step.
/**
 * How each class of a 5E sheet comes by its spells (SRD 5.1, 2014 rules), which spells are open to it, and what a level
 * brings. Pure, on both sides.
 *
 * - A cleric, a druid, a paladin and a class of one's own with `preparedSpells` prepare from their whole list: every
 *   spell of it is theirs, and the sheet keeps only what is prepared. A wizard prepares from the book, which is the rows
 *   of the sheet. Every other casting class knows its spells, and those are the rows too.
 * - The list is the library's as its reader was sent it (GET /api/campaigns/:id/spells, which leaves out what the DM
 *   hides): it is read each time and never copied onto the sheet. Of the rows of one name one counts (spellRank).
 * - Preparing a spell of the list writes its row (`prepareSpell`), marked `fromPreparing` with what was written. Taking
 *   the preparation away removes a row that still says just that, and only unmarks any other.
 *
 * Numbers warn, they never stop: more than a class allows and a spell off its list can be taken, and what is said of it
 * (`SpellCount`, `spellNote`) has the count, the limit and the reason in words.
 *
 * The 2024 edition has no table here yet, and a library that names no spell for a class has no list to read: both are
 * said (`[]`, `listed: false`), and the caller does what it did before.
 */

import { collectSheetFeatures } from '../featureEntries';
import { nameKey } from '../onePerName';
import {
  ABILITY_KEYS, FIFTH_EDITION_ABILITY_NAMES, MYSTIC_ARCANUM_LEVELS, classCastingOf, classPreparedMax, fifthEditionPreparedMax, hasSpellcastingFeature, highestSpellLevelFor, sheetAbilityScore, sheetClassLevels,
  type AbilityKey, type CasterKind, type ClassLevel,
} from './fifthEdition';
import { ritualCastable } from './effects/castingOptions';
import { innateSpells, type InnateSpell } from './effects/innate';
import { mappingName, type MappingRow } from './effects/resync';
import { SRD_FEATURES, baseFeatureName, mappingKeyParts, type FeatureOrigin } from './effects/srdFeatures';
import {
  alwaysFromFeatures, castingClasses, classesOfSubclass, classSpellAbility, isSpellOfClass, joinedLists, joinedSpells, listedSpellsNamed, resolveOwned, sameSubclass, sheetSpellAbility, spellLists,
  type AbilitySpell, type AlwaysSpell,
} from './spellAbility';

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const lower = (value: unknown): string => (typeof value === 'string' ? value.trim().toLowerCase() : '');
const same = (a: unknown, b: unknown): boolean => lower(a) !== '' && lower(a) === lower(b);
/** A spell's name as the library's lists compare it (utils/onePerName.ts): case and punctuation aside. */
const keyOf = (name: string): string => nameKey({ name });
const ordinal = (n: number): string => `${n}${['th', 'st', 'nd', 'rd'][n] ?? 'th'}`;
/** "A Cleric of level 3". */
const aClass = (name: string, level: number): string => `${/^[aeiou]/i.test(name) ? 'An' : 'A'} ${name} of level ${level}`;
const counted = (n: number, one: string, more = `${one}s`): string => `${n} ${n === 1 ? one : more}`;

// ---------------------------------------------------------------------------
// How a class comes by its spells
// ---------------------------------------------------------------------------

/** `list`: prepares from its whole list. `book`: prepares from what it has written down. `known`: casts what it has learned. */
export type SpellWay = 'list' | 'book' | 'known';

/** The schools a class's levelled spells come from; `freeAt`: the class levels at which one may be of any school. */
export interface ClassSchools { schools: string[]; freeAt?: number[] }

interface SpellCounts { features?: readonly string[]; cantripsKnown?: number; spellsKnown?: number; pactSlots?: { count: number; level: number } }

/** What is read of a class of the library (backend validators/classes.ts ClassProgressionSchema). */
export interface SpellClassRow {
  name: string;
  progression: {
    casterKind: CasterKind;
    spellcastingAbility?: string;
    preparedSpells?: { level: 'full' | 'half'; ability?: string };
    spellSchools?: ClassSchools;
    levels: readonly SpellCounts[];
  };
}

/** What is read of a subclass of the library: one that casts where its class does not. */
export interface SpellSubclassRow {
  name: string;
  className?: string;
  /** `features`: to know one named anew on the sheet. */
  progression: { features?: ReadonlyArray<{ level: number; name: string }>; spellcasting?: { casterKind: CasterKind; spellcastingAbility?: string; spellSchools?: ClassSchools; levels?: readonly SpellCounts[] } };
}

export interface SpellRules {
  /** The campaign's classes and subclasses, for the numbers their tables hold; without them those numbers are left out. */
  classes?: readonly SpellClassRow[];
  subclasses?: readonly SpellSubclassRow[];
  /** The instance's feature mappings, read before the SRD table. */
  mappings?: readonly MappingRow[];
  /** The campaign's edition; "2024" has no table here yet. */
  edition?: string;
}

/** One class of the sheet that casts, as if it were the character's only one (SRD 5.1, "Multiclassing", Spells Known and Prepared). */
export interface ClassSpells {
  /** As the sheet writes it. */
  name: string;
  level: number;
  way: SpellWay;
  /** Cantrips to choose; undefined where no table says. */
  cantrips?: number;
  /** Levelled spells to prepare, or to know; undefined where no table says. */
  max?: number;
  /** Spells a book holds by the class's level alone: six, and two more with each level. */
  book?: number;
  /** The highest level of spell it can know or prepare: its own table's, a warlock's pact slots'. 0 for cantrips alone. */
  highest: number;
  /** Where `cantrips` and `max` come from, in words with their numbers; empty where no table says. */
  why: { cantrips: string; spells: string };
  ability?: AbilityKey;
  /** The class lists its spells come from: its own, and the wizard's for a Fighter's or Rogue's subclass that names none. */
  lists: string[];
  /** Only spells of these schools, but for `anySchool` of them. */
  schools?: string[];
  anySchool?: number;
}

/** The SRD's casting classes, for a caller without the library's rows. */
const SRD_KINDS: Readonly<Record<string, CasterKind>> = {
  bard: 'full', cleric: 'full', druid: 'full', sorcerer: 'full', wizard: 'full', paladin: 'half', ranger: 'half', warlock: 'pact',
};

/** The classes that may change one spell they know at each level they gain (SRD 5.1). */
export const SPELL_SWAPPERS: ReadonlySet<string> = new Set(['bard', 'ranger', 'sorcerer', 'warlock']);

/** A class that prepares from a book: the wizard, and one whose own features up to its level, in the library or on the sheet, name a spellbook. */
function hasBook(data: unknown, c: ClassLevel, row: SpellClassRow | undefined): boolean {
  const isBook = (name: string) => /\bspell ?book\b/i.test(name);
  return same(c.name, 'wizard') || !!row?.progression.levels.slice(0, c.level).some((l) => l.features?.some(isBook))
    || collectSheetFeatures(data).some((f) => f.origin?.kind === 'class' && same(f.origin.owner, c.name) && isBook(f.name));
}

/**
 * For each class of the sheet that casts at its level, in the sheet's order, how it comes by its spells. Nothing for a class that
 * does not cast, or not yet (a paladin at 1st level), and nothing at all in the 2024 edition.
 */
export function classSpells(data: unknown, rules: SpellRules = {}): ClassSpells[] {
  if (rules.edition === '2024') return [];
  const classes = sheetClassLevels(data);
  const held = list(rec(data).classes).map(rec);
  const abilities = castingClasses(data);
  let adding: string[] | undefined;
  return classes.flatMap((c): ClassSpells[] => {
    const row = rules.classes?.find((r) => same(r.name, c.name));
    const own = row?.progression;
    const subclass = held.find((h) => same(h.name, c.name))?.subclass;
    const bySubclass = (own ? own.casterKind === 'none' : !SRD_KINDS[lower(c.name)])
      ? rules.subclasses?.find((s) => same(s.name, subclass) && (!s.className || same(s.className, c.name)))?.progression.spellcasting : undefined;
    const sub = bySubclass && bySubclass.casterKind !== 'none' ? bySubclass : undefined;
    const kind = sub?.casterKind ?? c.casting?.casterKind ?? own?.casterKind ?? SRD_KINDS[lower(c.name)] ?? 'none';
    if (kind === 'none' || (kind !== 'pact' && !hasSpellcastingFeature({ kind, level: c.level }, '2014'))) return [];
    const table = (sub ? sub.levels : own?.levels)?.[c.level - 1];
    // The sheet's word of how the class prepares, else the library's.
    const casting = c.casting ?? (own && classCastingOf(own));
    const prepares = classPreparedMax({ ...rec(data), classes: [{ name: c.name, level: c.level, ...(casting && { casting }) }] }, c.name);
    const way: SpellWay = prepares === undefined ? 'known' : hasBook(data, c, row) ? 'book' : 'list';
    const highest = (kind === 'pact' ? table?.pactSlots?.level : undefined) ?? highestSpellLevelFor({ kind, level: c.level }, '2014');
    const max = prepares ?? table?.spellsKnown;
    const limit = sub?.spellSchools ?? own?.spellSchools;
    const ability = abilities.find((a) => same(a.name, c.name))?.ability ?? sheetSpellAbility({ spellcasting: { ability: sub?.spellcastingAbility ?? own?.spellcastingAbility } });
    // shortcut: no row says whose list a Fighter's or Rogue's casting subclass learns from, unless a feature adds one: the wizard's, as the sheet's own picker takes it.
    const wizards = kind === 'third' && /^(fighter|rogue)$/i.test(c.name) && !(adding ??= joinedLists(data).flatMap((j) => j.classes)).some((n) => same(n, c.name));
    const who = aClass(c.name, c.level);
    const by = casting?.preparedSpells?.ability ?? FIFTH_EDITION_ABILITY_NAMES[ABILITY_KEYS.indexOf(classSpellAbility(c.name) ?? 'int')];
    const typedScore = rec(rec(rec(data).stats)[by]).score;
    const score = typeof typedScore === 'number' ? sheetAbilityScore(data, by, typedScore) : 10;
    return [{
      name: c.name, level: c.level, way,
      why: {
        cantrips: table?.cantripsKnown === undefined ? '' : `${who} knows ${counted(table.cantripsKnown, 'cantrip')}.`,
        spells: max === undefined ? '' : way === 'known' ? `${who} knows ${counted(max, 'spell')}.` : `${who} with ${by[0].toUpperCase()}${by.slice(1)} ${score} prepares ${max}.`,
      },
      ...(table?.cantripsKnown !== undefined && { cantrips: table.cantripsKnown }),
      ...(max !== undefined && { max }),
      ...(way === 'book' && { book: 6 + 2 * (c.level - 1) }),
      highest,
      ...(ability && { ability }),
      lists: wizards ? [c.name, 'Wizard'] : [c.name],
      ...(limit && { schools: limit.schools, anySchool: limit.freeAt?.filter((l) => l <= c.level).length ?? 0 }),
    }];
  });
}

// ---------------------------------------------------------------------------
// Spells given on top of a class's number
// ---------------------------------------------------------------------------

/** What a feature of the sheet teaches (a mapping's `learn`) beside what the class's table counts. */
interface Taught {
  feature: string;
  /** The classes it is a feature of; null for a species' or a feat's. */
  classes: string[] | null;
  /** Given outright, by name. */
  names: string[];
  /** The player's to pick: so many, cantrips or levelled ones. */
  pick?: { count: number; cantrips: boolean; list?: string };
}

/** The SRD's subclasses that teach by a feature, by the feature's name. */
let teachers: Map<string, string[]> | undefined;
const srdTeachers = (): Map<string, string[]> => (teachers ??= Object.entries(SRD_FEATURES).reduce((by, [key, { learn }]) => {
  const { kind, owner, name } = mappingKeyParts(key);
  return kind === 'subclass' && learn ? by.set(name, [...(by.get(name) ?? []), baseFeatureName(owner)]) : by;
}, new Map<string, string[]>()));

/** The features a class or subclass of the library gives, by name as a mapping has it, with their level. */
function libraryFeatures(rules: SpellRules, origin: FeatureOrigin): Array<{ name: string; level: number }> {
  const named = origin.kind === 'class' ? rules.classes?.find((c) => same(c.name, origin.owner))?.progression.levels.flatMap((l, i) => (l.features ?? []).map((name) => ({ name, level: i + 1 })))
    : origin.kind === 'subclass' ? rules.subclasses?.find((s) => sameSubclass(s.name, origin.owner))?.progression.features : undefined;
  return (named ?? []).map((f) => ({ name: mappingName(f.name), level: f.level }));
}

function taughtOf(data: unknown, rules: SpellRules): Taught[] {
  const features = collectSheetFeatures(data);
  const mine = (rules.mappings ?? []).filter((m) => m.mapping.learn || SRD_FEATURES[`${m.kind}:${m.owner}:${m.name}`.toLowerCase()]?.learn);
  const held = list(rec(data).classes).map(rec);
  const names = sheetClassLevels(data).map((c) => c.name);
  const race = rec(data).race;
  // By name, so that nothing below looks through them all for each feature.
  const rowsOf = new Map<string, MappingRow[]>();
  for (const m of mine) rowsOf.set(lower(m.name), [...(rowsOf.get(lower(m.name)) ?? []), m]);
  const learnOf = (origin: FeatureOrigin, name: string) => resolveOwned(origin, name, rowsOf.get(mappingName(name)) ?? []);
  const owners: FeatureOrigin[] = [
    ...held.flatMap((c) => (lower(c.subclass) ? [{ kind: 'subclass' as const, owner: String(c.subclass) }] : [])), ...names.map((owner) => ({ kind: 'class' as const, owner })),
    ...(lower(race) ? [{ kind: 'species' as const, owner: String(race) }] : []),
  ];
  // A sheet without a list of classes names no subclass: that of its one class whose feature it is, where only one is.
  const unsaid = (name: string): FeatureOrigin | undefined => {
    if (held.length || names.length !== 1) return undefined;
    const teaching = new Set([...(srdTeachers().get(mappingName(name)) ?? []), ...(rowsOf.get(mappingName(name)) ?? []).filter((m) => m.kind === 'subclass').map((m) => baseFeatureName(m.owner))]);
    if (!teaching.size) return undefined;
    const found = (rules.subclasses ?? []).filter((s) => (teaching.has('*') || teaching.has(baseFeatureName(s.name))) && (!s.className || same(s.className, names[0])) && learnOf({ kind: 'subclass', owner: s.name }, name)?.mapping.learn);
    return found.length === 1 ? { kind: 'subclass', owner: found[0].name } : undefined;
  };
  const listed = new Set(features.map((f) => mappingName(f.name)));
  // A feature named anew by hand keeps its origin: it is the one of that class or subclass, gained at its level, that the sheet does not
  // list. Where more than one is missing, or the origin says no level, nothing is guessed.
  const renamed = (origin: FeatureOrigin, name: string): string | undefined => {
    if (origin.level === undefined) return undefined;
    const all = libraryFeatures(rules, origin);
    if (all.some((f) => f.name === mappingName(name))) return undefined;
    const missing = new Set(all.filter((f) => f.level === origin.level && !listed.has(f.name)).map((f) => f.name));
    return missing.size === 1 ? [...missing][0] : undefined;
  };
  // An option of a choice keeps its spells on rows of its own, which count toward nothing (effects/choices.ts).
  const options = new Set(spellRows(data).flatMap((row) => (row.fromChoice ? [lower(rec(row.fromChoice).option)] : [])));
  const seen = new Set<string>();
  return features.flatMap((f): Taught[] => {
    const origin = f.origin ?? [...owners, { kind: 'feat' as const, owner: f.name }].find((o) => learnOf(o, f.name)?.mapping.learn) ?? unsaid(f.name);
    const found = origin && (learnOf(origin, f.name) ?? learnOf(origin, renamed(origin, f.name) ?? ''));
    const learn = found?.mapping.learn;
    if (!learn || options.has(mappingName(f.name))) return [];
    // The same entry standing twice by mistake is one feature; a feat taken with another choice, or a feature gained again at a later level, is another.
    const entry = `${found.key}|${lower(f.name)}|${f.origin?.level ?? ''}`;
    if (seen.has(entry)) return [];
    seen.add(entry);
    const classes = origin!.kind === 'class' ? names.filter((n) => same(n, origin!.owner)) : origin!.kind === 'subclass' ? classesOfSubclass(data, origin!.owner) : null;
    const pick = learn.pick && !learn.pick.withinKnown && !learn.pick.alwaysPrepared ? learn.pick : undefined;
    return [{ feature: f.name, classes, names: learn.cantrips ?? [], ...(pick && { pick: { count: pick.count, cantrips: pick.level === 0, ...(pick.list && { list: pick.list }) } }) }];
  });
}

interface OnTop { count: number; features: string[] }

/**
 * How many cantrips or levelled spells a class has beyond its table. A species' or a feat's pick goes to the class whose list it is
 * from, else to the one the sheet names, else to the first; one that stands on the sheet as no class's (`apart`) raises nothing.
 */
function onTopOf(data: unknown, taught: readonly Taught[], ways: readonly ClassSpells[], way: ClassSpells, cantrips: boolean, apart: readonly SheetRow[]): OnTop {
  // A class that prepares has no number of spells known for a pick to raise.
  if (!cantrips && way.way !== 'known') return { count: 0, features: [] };
  let standing = apart.filter((row) => (row.level === 0) === cantrips && !row.fromChoice).length;
  const out: OnTop = { count: 0, features: [] };
  for (const { feature, classes, pick } of taught) {
    if (!pick || pick.cantrips !== cantrips) continue;
    let { count } = pick;
    if (classes) {
      if (!classes.some((c) => same(c, way.name))) continue;
    } else {
      const own = Math.min(standing, count);
      standing -= own;
      count -= own;
      const home = ways.find((w) => same(w.name, pick.list)) ?? ways.find((w) => same(w.name, rec(rec(data).spellcasting).class)) ?? ways[0];
      if (home !== way) continue;
    }
    if (count > 0) { out.count += count; out.features.push(feature); }
  }
  return out;
}

/** A limit and its reason with what comes on top: "A Druid of level 2 knows 2 cantrips, and Bonus Cantrip gives 1 more." */
const withOnTop = (limit: number | undefined, why: string, more: OnTop): [number | undefined, string] => (limit === undefined || more.count === 0 ? [limit, why]
  : [limit + more.count, `${why.replace(/\.$/, '')}, and ${more.features.join(' and ')} ${more.features.length > 1 ? 'give' : 'gives'} ${more.count} more.`]);

/** A warlock's spell above 5th level is its Mystic Arcanum, which its Spells Known does not count (SRD 5.1). */
const isArcanum = (className: string, level: number): boolean => same(className, 'warlock') && level > 5;
const arcanumReached = (way: Pick<ClassSpells, 'name' | 'level'>, level: number): boolean =>
  isArcanum(way.name, level) && MYSTIC_ARCANUM_LEVELS.some((a) => a.spellLevel === level && a.warlockLevel <= way.level);

// ---------------------------------------------------------------------------
// What is said of a number, and of a spell off the list
// ---------------------------------------------------------------------------

/** `open`: within the limit, or none is known. `over`: more than it, which is allowed and said. */
export interface SpellCount {
  kind: 'open' | 'over';
  count: number;
  /** Null where no table says. */
  limit: number | null;
  /** The reason with its numbers: "A Cleric of level 3 with Wisdom 16 prepares 6." Empty without a limit. */
  why: string;
}

/** A spell the class does not have open to it, which may be taken all the same. */
export interface SpellNote { kind: 'not on the list'; why: string }

const countOf = (count: number, limit: number | null | undefined, why: string): SpellCount => ({ kind: limit != null && count > limit ? 'over' : 'open', count, limit: limit ?? null, why });

/**
 * What to say where a spell of the library is taken for a class: that it is not on its list, with what features add to it, or is of
 * a higher level than the class has. Null for one that is open to it, and for one the library puts on no list at all.
 */
export function spellNote(data: unknown, way: ClassSpells, spell: { name: string; level: number; classes?: readonly string[] | null }, mappings: readonly MappingRow[] = []): SpellNote | null {
  if (!spell.classes?.length || alwaysFromFeatures(data, mappings).some((s) => keyOf(s.name) === keyOf(spell.name) && s.classes.some((c) => same(c, way.name)))) return null;
  const on = spellLists(data, spell);
  if (!way.lists.some((l) => on.some((o) => same(o, l)))) return { kind: 'not on the list', why: `${spell.name} is not on the ${way.lists[way.lists.length - 1]} spell list.` };
  if (spell.level <= way.highest || arcanumReached(way, spell.level)) return null;
  return { kind: 'not on the list', why: `${spell.name} is of ${ordinal(spell.level)} level. ${aClass(way.name, way.level)} ${way.way === 'known' ? 'learns' : 'prepares'} ${way.highest ? `spells up to ${ordinal(way.highest)} level` : 'cantrips only'}.` };
}

// ---------------------------------------------------------------------------
// The library, one row for each name
// ---------------------------------------------------------------------------

/** What is read of a spell of the library as its list answers the reader (backend services/spellLibrary.ts listSpells). */
export interface LibrarySpell {
  id: string;
  name: string;
  source: string;
  campaignId: string | null;
  level: number;
  school?: string | null;
  ritual?: boolean;
  concentration?: boolean;
  classes?: readonly string[] | null;
  updatedAt?: string;
}

/** Whose row a name means, lowest first: the campaign's own, the server's own, one imported from a book, the SRD's. */
export const spellRank = (spell: { source: string; campaignId?: string | null }): number =>
  (spell.campaignId ? 0 : spell.source === 'srd' ? 3 : spell.source.startsWith('custom:') ? 2 : 1);

const collator = new Intl.Collator('en');
const byLevelAndName = (a: { level: number; name: string }, b: { level: number; name: string }) => a.level - b.level || collator.compare(a.name, b.name);

interface Indexed<S> { spell: S; key: string; classes: readonly string[]; ids: string[] }
interface Index<S> { spells: Indexed<S>[]; byKey: Map<string, Indexed<S>>; keyOfId: Map<string, string> }

const indexes = new WeakMap<object, Index<LibrarySpell>>();

/** The library by name, worked out once for a list: of each name the row it means, on the class lists of that row, or, where it records none, of the next that does. */
function indexOf<S extends LibrarySpell>(library: readonly S[]): Index<S> {
  const known = indexes.get(library);
  if (known) return known as Index<S>;
  const groups = new Map<string, S[]>();
  const keyOfId = new Map<string, string>();
  for (const spell of library) {
    const key = keyOf(spell.name);
    keyOfId.set(spell.id, key);
    const group = groups.get(key);
    if (group) group.push(spell);
    else groups.set(key, [spell]);
  }
  const spells = [...groups].map(([key, rows]): Indexed<S> => {
    const ranked = rows.length > 1 ? [...rows].sort((a, b) => spellRank(a) - spellRank(b)) : rows;
    return { spell: ranked[0], key, classes: ranked.find((r) => r.classes?.length)?.classes ?? [], ids: rows.map((r) => r.id) };
    // In the order a class's spells are given, so that sorting those of one costs next to nothing.
  }).sort((a, b) => byLevelAndName(a.spell, b.spell));
  const index: Index<S> = { spells, byKey: new Map(spells.map((s) => [s.key, s])), keyOfId };
  indexes.set(library, index as unknown as Index<LibrarySpell>);
  return index;
}

// ---------------------------------------------------------------------------
// The spells open to a class
// ---------------------------------------------------------------------------

/** `list`: the class's own. `added`: a feature adds it to that list. `always`: a feature keeps it prepared. `given`: a species, feat or feature gives it by a rule of its own. `sheet`: only the sheet says so. */
export type SpellSourceKind = 'list' | 'added' | 'always' | 'given' | 'sheet';
export interface SpellSource { kind: SpellSourceKind; text: string }

/**
 * `always`: prepared by a feature, for good. `prepared`. `known`: learned, a cantrip too. `book`: in the book, not prepared.
 * `open`: none of these yet: to prepare from the list, to write into the book, or to learn. `given`: castable by its own rule alone.
 */
export type SpellState = 'always' | 'prepared' | 'known' | 'book' | 'open' | 'given';

/** How the rows of a spell were found, for prepareSpell to find the same ones again on a sheet that may have changed since. */
export interface FoundRows {
  /** Every library row of the name, and the class lists the name is on. */
  ids: readonly string[];
  classes: readonly string[];
  rows: Array<{ index: number; name: string; librarySpellId?: string; class?: string }>;
  /** The library links of rows that have this name but are another spell's. */
  others: readonly string[];
}

export interface OpenSpell<S extends LibrarySpell = LibrarySpell> {
  name: string;
  level: number;
  /** The library's row as the reader has it; absent for one it does not show. */
  spell?: S;
  /** The sheet's rows of it (`spellcasting.spells`), the one that says most first. */
  rows: number[];
  sources: SpellSource[];
  /** For prepareSpell. */
  found: FoundRows;
  state: SpellState;
  /** It can be cast now with a slot, or at will as a cantrip. */
  castable: boolean;
  /** It can be cast now as a ritual, by its class's rule. */
  ritual: boolean;
  /** It counts toward the class's maximum. */
  counts: boolean;
  /** It is on the sheet for the class, but not open to it. */
  note?: SpellNote;
  /** Of a school the class learns only now and then (ClassSpells.anySchool). */
  otherSchool?: true;
  /** What a species, a feat or a feature lets the character do with it: "once, back after a long rest". */
  rule?: string;
}

export interface SpellLevel<S extends LibrarySpell = LibrarySpell> { level: number; spells: OpenSpell<S>[] }

export interface OpenClassSpells<S extends LibrarySpell = LibrarySpell> extends ClassSpells {
  /** The library names spells for the class. False: there is no list to read, and the rows of the sheet are all there is. */
  listed: boolean;
  cantripSpells: OpenSpell<S>[];
  /** Levelled spells, by level then name; only levels that have one. */
  levels: SpellLevel<S>[];
  /**
   * Cantrips chosen, and levelled spells prepared or known, against `cantrips` and `max` and what features let the class learn on top
   * (`limit`). What is always prepared, a cantrip a feature gives outright and a warlock's Mystic Arcanum count toward nothing.
   */
  counts: { cantrips: SpellCount; spells: SpellCount };
}

export interface OpenSpells<S extends LibrarySpell = LibrarySpell> {
  classes: OpenClassSpells<S>[];
  /** Spells of no class of the sheet: a species', a feat's, a feature's. */
  others: OpenSpell<S>[];
}

interface SheetRow extends AbilitySpell { name: string; level: number; prepared?: boolean; alwaysPrepared?: boolean; ritual?: boolean; alwaysFrom?: { feature: string }; librarySpellId?: string }

const RECHARGE: Readonly<Record<string, string>> = { short: 'back after a short or long rest', long: 'back after a long rest' };

/** An innate spell's own rule, in words. */
function ruleOf(s: InnateSpell): string {
  const uses = !s.uses ? 'at will' : s.cost ? `for ${s.cost.amount} of ${s.cost.names[0]}` : [s.uses.max === 1 ? 'once' : `${s.uses.max} times`, RECHARGE[s.uses.recharge]].filter(Boolean).join(', ');
  return [s.ritualOnly ? 'as a ritual only' : s.pactSlot ? `${uses}, with a Warlock slot` : uses, ...(s.slotsToo ? ['or with a slot'] : [])].join(', ');
}

/** The feature a choice's key names, as words: "subclass:circle of the land:circle spells" is "Circle Spells". */
const choiceWords = (feature: string | undefined): string | undefined =>
  (feature ? mappingKeyParts(feature).name.replace(/(^|\s)\p{L}/gu, (c) => c.toUpperCase()) : undefined);

/** What a row is known again by. */
const refOf = (row: SheetRow, index: number): FoundRows['rows'][number] => ({ index, name: row.name, ...(row.librarySpellId && { librarySpellId: row.librarySpellId }), ...(row.class && { class: row.class }) });

const spellRows = (data: unknown): SheetRow[] => list(rec(rec(data).spellcasting).spells).map(rec) as unknown as SheetRow[];

/** What a row says for a class of this way; a row that says more goes first. */
const STATE_RANK: SpellState[] = ['always', 'prepared', 'known', 'book', 'open', 'given'];
function rowState(row: SheetRow, way: SpellWay): SpellState {
  if (row.level === 0) return 'known';
  if (row.alwaysPrepared) return 'always';
  if (way === 'known') return 'known';
  return row.prepared ? 'prepared' : way === 'book' ? 'book' : 'open';
}

/** The spells of one class, as they are gathered: by name, each with its sources. */
class Gathered<S extends LibrarySpell> {
  readonly entries = new Map<string, OpenSpell<S>>();
  add(key: string, said: { name: string; level: number; spell?: S }, source: SpellSource): OpenSpell<S> {
    let entry = this.entries.get(key);
    if (!entry) this.entries.set(key, entry = { ...said, rows: [], sources: [], found: { ids: [], classes: [], rows: [], others: [] }, state: 'open', castable: false, ritual: false, counts: false });
    if (!entry.sources.some((s) => s.text === source.text)) entry.sources.push(source);
    return entry;
  }
  raise(entry: OpenSpell<S>, state: SpellState): void {
    if (STATE_RANK.indexOf(state) < STATE_RANK.indexOf(entry.state)) entry.state = state;
  }
  sorted(): OpenSpell<S>[] {
    return [...this.entries.values()].sort(byLevelAndName);
  }
}

/**
 * The spells open to each casting class of the sheet, by level, each with where it comes from and how it stands, and those of no
 * class. `library` is the list the server answered this reader with; nothing is written. A spell with two sources is there once
 * with both; one two classes of the character have on their lists is there for each, as each prepares it for itself.
 */
export function openSpells<S extends LibrarySpell>(data: unknown, library: readonly S[], rules: SpellRules = {}): OpenSpells<S> {
  const ways = classSpells(data, rules);
  if (rules.edition === '2024') return { classes: [], others: [] };
  const index = indexOf(library);
  const rows = spellRows(data);
  const keyOfRow = (row: { name: string; librarySpellId?: string }) => (row.librarySpellId ? index.keyOfId.get(row.librarySpellId) : undefined) ?? keyOf(row.name);
  /** By name, the links of rows that have the name but are linked to another spell. */
  const linkedElsewhere = new Map<string, string[]>();
  for (const { name, librarySpellId: id } of rows) {
    const [key, linked] = [keyOf(String(name ?? '')), id && index.keyOfId.get(id)];
    if (id && linked && linked !== key) linkedElsewhere.set(key, [...(linkedElsewhere.get(key) ?? []), id]);
  }
  const always = alwaysFromFeatures(data, rules.mappings);
  const added = joinedSpells(data);
  const addedLists = joinedLists(data);
  const typed = list(rec(rec(data).spellcasting).cantrips).filter((n): n is string => typeof n === 'string' && !!n.trim());
  const innate = innateSpells(data).filter((s) => s.spell);
  const mine = new Set<number>();
  const typedTaken = new Set<string>();

  const gathered = ways.map((way) => {
    const g = new Gathered<S>();
    const isMine = (c: string) => same(c, way.name);
    for (const s of always.filter((a) => a.classes.some(isMine))) {
      const found = index.byKey.get(keyOf(s.name));
      const level = found?.spell.level ?? s.spellLevel ?? Math.max(1, levelAt(data, rules, way, s));
      g.add(keyOf(s.name), { name: found?.spell.name ?? s.name, level, ...(found && { spell: found.spell }) }, { kind: 'always', text: `${s.owner}: ${s.feature}` }).state = 'always';
    }
    const onList = new Set(way.lists.map(lower));
    const byName = new Map(added.filter((j) => j.classes.some(isMine)).map((j) => [keyOf(j.name), j.feature]));
    const byList = addedLists.filter((j) => j.classes.some(isMine));
    let listed = false;
    for (const { spell, key, classes } of index.spells) {
      const own = classes.find((c) => onList.has(lower(c)));
      listed ||= !!own;
      const whole = own ? undefined : byList.find((j) => classes.some((c) => same(c, j.name)));
      listed ||= !!whole;
      const feature = byName.get(key) ?? whole?.feature;
      if (!own && !feature) continue;
      // Above what the class can learn or prepare; one a feature keeps prepared is there already.
      if (spell.level > way.highest && !g.entries.has(key)) continue;
      const said = { name: spell.name, level: spell.level, spell };
      if (own) g.add(key, said, { kind: 'list', text: `${own} spell list` });
      if (feature) g.add(key, said, { kind: 'added', text: feature });
    }
    return { way, g, listed };
  });

  // The sheet's rows, each with the class it is of: one that says nothing by the lists of the library.
  rows.forEach((row, i) => {
    if (typeof row.name !== 'string') return;
    const key = keyOfRow(row);
    const found = index.byKey.get(key);
    for (const { way, g } of gathered) {
      if (!isSpellOfClass(data, row, way.name, found?.classes)) continue;
      mine.add(i);
      const from = choiceWords((row.fromChoice ?? row.alwaysFrom)?.feature);
      const had = g.entries.get(key);
      const source: SpellSource | undefined = from && !had?.sources.some((s) => s.text.toLowerCase().includes(from.toLowerCase())) ? { kind: row.alwaysPrepared ? 'always' : 'given', text: from }
        : had ? undefined : { kind: row.alwaysPrepared ? 'always' : 'sheet', text: row.alwaysPrepared ? 'Always prepared' : 'On the sheet' };
      const entry = source ? g.add(key, { name: found?.spell.name ?? row.name, level: row.level, ...(found && { spell: found.spell }) }, source) : had!;
      const state = rowState(row, way.way);
      const first = entry.rows[0] === undefined || STATE_RANK.indexOf(state) < STATE_RANK.indexOf(rowState(rows[entry.rows[0]], way.way));
      if (first) entry.rows.unshift(i);
      else entry.rows.push(i);
      g.raise(entry, state);
      // A choice's spells stand beside what the class knows; what is prepared counts as the sheet counts it.
      if (row.level > 0 && !row.alwaysPrepared && (state === 'prepared' || (state === 'known' && !row.fromChoice))) entry.counts = true;
      if (row.level === 0 && !row.fromChoice) entry.counts = true;
    }
  });
  for (const name of typed) {
    const key = keyOf(name);
    const found = index.byKey.get(key);
    const of = gathered.filter(({ way }) => isSpellOfClass(data, { name }, way.name, found?.classes));
    for (const { g } of of) {
      const entry = g.add(key, { name: found?.spell.name ?? name, level: 0, ...(found && { spell: found.spell }) }, g.entries.get(key)?.sources[0] ?? { kind: 'sheet', text: 'On the sheet' });
      entry.counts = true;
      g.raise(entry, 'known');
      typedTaken.add(key);
    }
  }

  // What a species, a feat or a feature gives by a rule of its own: beside the class's entry where it has the spell, else apart.
  const others = new Gathered<S>();
  const give = (key: string, said: { name: string; level: number; spell?: S }, source: SpellSource, rule: string | undefined, of: string | undefined, row?: number) => {
    const at = gathered.filter(({ way, g }) => g.entries.has(key) && (!of || same(way.name, of)));
    const home = at.length ? at.map(({ g }) => g) : [(of && gathered.find(({ way }) => same(way.name, of))?.g) || others];
    for (const g of home) {
      const fresh = !g.entries.has(key);
      const entry = g.add(key, said, source);
      if (fresh) entry.state = 'given';
      if (rule) entry.rule = entry.rule ? `${entry.rule}; ${rule}` : rule;
      if (row !== undefined) entry.rows.push(row);
      if (row !== undefined || said.level === 0) entry.castable = true;
    }
  };
  rows.forEach((row, i) => {
    if (mine.has(i) || typeof row.name !== 'string') return;
    const found = index.byKey.get(keyOfRow(row));
    give(keyOfRow(row), { name: found?.spell.name ?? row.name, level: row.level, ...(found && { spell: found.spell }) },
      { kind: 'given', text: choiceWords(row.fromChoice?.feature) ?? (lower(row.class) ? String(row.class) : 'On the sheet') }, undefined, undefined, i);
  });
  for (const name of typed.filter((n) => !typedTaken.has(keyOf(n)))) {
    const found = index.byKey.get(keyOf(name));
    give(keyOf(name), { name: found?.spell.name ?? name, level: 0, ...(found && { spell: found.spell }) }, { kind: 'sheet', text: 'On the sheet' }, undefined, undefined);
  }
  for (const s of innate) {
    const key = keyOf(s.spell!);
    const found = index.byKey.get(key);
    give(key, { name: found?.spell.name ?? s.spell!, level: found?.spell.level ?? s.level ?? 0, ...(found && { spell: found.spell }) }, { kind: 'given', text: s.source }, ruleOf(s), s.class);
  }

  const limit = fifthEditionPreparedMax(data, rules.edition);
  const taught = taughtOf(data, rules);
  const apart = rows.filter((_, i) => !mine.has(i));
  const preparing = ways.filter((w) => w.way !== 'known').length;
  return {
    classes: gathered.map(({ way, g, listed }) => {
      // A maximum typed by hand is one for the whole sheet: a lone preparing class's own.
      const max = way.way !== 'known' && preparing === 1 && limit.mode === 'manual' && limit.max !== undefined ? limit.max : way.max;
      const spells = g.sorted();
      const given = new Set(taught.filter((t) => !t.classes || t.classes.some((c) => same(c, way.name))).flatMap((t) => t.names.map(keyOf)));
      const [cantrips, whyCantrips] = withOnTop(way.cantrips, way.why.cantrips, onTopOf(data, taught, ways, way, true, apart));
      const [most, whySpells] = withOnTop(max, max === way.max ? way.why.spells : `The maximum typed on the sheet is ${max}.`, onTopOf(data, taught, ways, way, false, apart));
      for (const entry of spells) {
        // Kept prepared by a feature, though the sheet's own row of it was prepared before that.
        if (entry.state === 'always' || isArcanum(way.name, entry.level) || (entry.level === 0 && given.has(keyOf(entry.name)))) entry.counts = false;
        if (arcanumReached(way, entry.level) && entry.state === 'known') entry.rule ??= 'Mystic Arcanum, once without a slot, back after a long rest';
        const known = index.byKey.get(keyOf(entry.name));
        entry.found = { ids: known?.ids ?? [], classes: known?.classes ?? [], rows: entry.rows.map((i) => refOf(rows[i], i)), others: linkedElsewhere.get(keyOf(entry.name)) ?? [] };
        entry.castable ||= ['always', 'prepared', 'known'].includes(entry.state);
        const ritual = entry.spell?.ritual || entry.rows.some((i) => rows[i].ritual);
        if (ritual && entry.state !== 'open' && entry.state !== 'given') {
          entry.ritual = ritualCastable(data, { ritual: true, class: way.name, prepared: entry.state === 'prepared', alwaysPrepared: entry.state === 'always' });
        }
        // Only the sheet says it is the class's: where the library has a list, why it is not open.
        const note = listed && entry.spell && entry.sources.every((x) => x.kind === 'sheet') ? spellNote(data, way, { ...entry.spell, classes: index.byKey.get(keyOf(entry.name))?.classes }) : null;
        if (note) entry.note = note;
        if (way.schools && entry.level > 0 && entry.spell?.school?.trim() && !way.schools.some((s) => same(s, entry.spell!.school))) entry.otherSchool = true;
      }
      const levels: SpellLevel<S>[] = [];
      for (const entry of spells) {
        if (entry.level === 0) continue;
        if (levels[levels.length - 1]?.level !== entry.level) levels.push({ level: entry.level, spells: [] });
        levels[levels.length - 1].spells.push(entry);
      }
      const counts = {
        cantrips: countOf(spells.filter((s) => s.level === 0 && s.counts).length, cantrips, whyCantrips),
        spells: countOf(spells.filter((s) => s.level > 0 && s.counts).length, most, whySpells),
      };
      return { ...way, ...(max !== undefined && { max }), listed, cantripSpells: spells.filter((s) => s.level === 0), levels, counts };
    }),
    others: others.sorted(),
  };
}

/** The highest spell level of the class at the level an always prepared group comes, for a spell the library does not show. */
function levelAt(data: unknown, rules: SpellRules, way: ClassSpells, s: AlwaysSpell): number {
  const at = list(rec(data).classes).map(rec).map((c) => (same(c.name, way.name) ? { ...c, level: s.from } : c));
  return classSpells({ ...rec(data), classes: at }, rules).find((w) => same(w.name, way.name))?.highest ?? 1;
}

// ---------------------------------------------------------------------------
// Preparing
// ---------------------------------------------------------------------------

/** What preparing wrote into a row, kept on it (`fromPreparing`): a row that still says the same was changed by nobody. */
export interface PreparedRow { name: string; level: number; ritual: boolean; concentration: boolean; class: string; ability?: AbilityKey }

/** The spell to prepare: an entry of openSpells has it all. Without `found` its rows are looked for by the library's id and the name. */
export interface SpellToPrepare { name: string; level: number; spell?: Omit<LibrarySpell, 'source' | 'campaignId'>; found?: FoundRows }

/** The sheet's rows of a spell for a class: those openSpells found, where they stand now, and any written since that it would find. */
function rowsToPrepare(data: unknown, spells: readonly SheetRow[], className: string, { name, spell, found }: SpellToPrepare): number[] {
  const key = keyOf(spell?.name ?? name);
  const ids = found?.ids ?? (spell ? [spell.id] : []);
  const again = (found?.rows ?? []).flatMap((ref) => {
    const is = (row: SheetRow | undefined) => !!row && row.name === ref.name && row.librarySpellId === ref.librarySpellId && row.class === ref.class;
    const at = is(spells[ref.index]) ? ref.index : spells.findIndex(is);
    return at >= 0 ? [at] : [];
  });
  const lists = found?.classes ?? spell?.classes ?? undefined;
  // By the link, else by the name, as a link may be dead. A row linked to a spell of another name is that one's, whatever it is called.
  const since = spells.flatMap((row, i) => (row.level > 0
    && ((!!row.librarySpellId && ids.includes(row.librarySpellId)) || (keyOf(String(row.name ?? '')) === key && !found?.others.includes(row.librarySpellId ?? '')))
    && isSpellOfClass(data, row, className, lists) ? [i] : []));
  return [...new Set([...again, ...since])].filter((i) => spells[i].level > 0);
}

/** The fields of a row preparing writes, which are no change by hand. */
const WRITTEN = new Set(['name', 'level', 'ritual', 'concentration', 'class', 'ability', 'prepared', 'librarySpellId', 'libraryAppliedId', 'librarySyncedAt', 'fromPreparing']);
const SAID = ['name', 'level', 'ritual', 'concentration', 'class', 'ability'] as const;

/** Whether only preparing wrote the row and nobody changed it since. */
export function onlyPrepared(row: unknown): boolean {
  const r = rec(row);
  if (!r.fromPreparing) return false;
  const was = rec(r.fromPreparing);
  return Object.keys(r).every((k) => WRITTEN.has(k) || r[k] === undefined) && SAID.every((k) => r[k] === was[k]);
}

/** The row of the sheet a spell of a class's list stands for, prepared: what preparing writes, and what casting an always prepared spell without a row reads. */
export function preparedRow(way: Pick<ClassSpells, 'name' | 'ability'>, { name, level, spell }: SpellToPrepare) {
  // The ability is kept on the row only where the SRD does not say the class's.
  const ability = classSpellAbility(way.name) ? undefined : way.ability;
  const said: PreparedRow = { name: spell?.name ?? name, level: spell?.level ?? level, ritual: spell?.ritual ?? false, concentration: spell?.concentration ?? false, class: way.name, ...(ability && { ability }) };
  return { ...said, prepared: true, ...(spell && { librarySpellId: spell.id, libraryAppliedId: spell.id, ...(spell.updatedAt && { librarySyncedAt: spell.updatedAt }) }), fromPreparing: said };
}

/**
 * The sheet with a spell of `way` prepared, or no longer. One without a row gets its row; a row only preparing wrote goes again, any
 * other stays and is unmarked. Set, not flipped, so that a save made again after a 409 does the same. Over the maximum is allowed.
 * So is a spell off the list (spellNote), and one a book does not hold yet, which is written into it. Throws for what has no
 * meaning: a cantrip, an always prepared spell taken away, a class that prepares none.
 */
export function prepareSpell<T>(data: T, way: Pick<ClassSpells, 'name' | 'way' | 'ability'>, target: SpellToPrepare, on: boolean, mappings: readonly MappingRow[] = []): T {
  const name = target.spell?.name ?? target.name;
  if ((target.spell?.level ?? target.level) === 0) throw new Error('A cantrip is never prepared.');
  if (way.way === 'known') throw new Error(`${way.name}: this class knows its spells and prepares none.`);
  const spells = spellRows(data);
  const key = keyOf(name);
  const mine = rowsToPrepare(data, spells, way.name, target);
  const always = mine.some((i) => spells[i].alwaysPrepared)
    || alwaysFromFeatures(data, mappings).some((s) => keyOf(s.name) === key && s.classes.some((c) => same(c, way.name)));
  if (always) {
    if (!on) throw new Error(`${name} is always prepared.`);
    return data;
  }
  const write = (next: readonly unknown[]): T => ({ ...data, spellcasting: { ...rec(rec(data).spellcasting), spells: next } });
  if (on) {
    if (mine.some((i) => spells[i].prepared)) return data;
    if (mine.length) return write(spells.map((row, i) => (i === mine[0] ? { ...row, prepared: true } : row)));
    return write([...spells, preparedRow(way, target)]);
  }
  if (!mine.some((i) => spells[i].prepared)) return data;
  return write(spells.flatMap((row, i): unknown[] => (!mine.includes(i) || !row.prepared ? [row] : onlyPrepared(row) ? [] : [{ ...row, prepared: false }])));
}

/**
 * Whether a spell cast without a row on the sheet is one that is not prepared, which is said and never refused: it is on the list of a class of the sheet that prepares from it
 * (a class beside it that knows its spells has a row for each). As a `ritual` also on a wizard's, whose book is the rows; a wizard's
 * other casts are left to the table, as the sheet does not say. Not for one a feature gives or keeps always prepared, and not in the 2024 edition. `lists`: the
 * library's class lists of the spell.
 */
export function unpreparedOfList(data: unknown, spell: { id?: string | null; name: string; level: number; classes: readonly string[] }, rules: Pick<SpellRules, 'mappings' | 'edition'> & { ritual?: boolean } = {}): boolean {
  if (spell.level < 1 || rules.edition === '2024' || listedSpellsNamed(data, spell).length > 0) return false;
  const lists = spellLists(data, spell);
  if (!classSpells(data).some((c) => (c.way === 'list' || (c.way === 'book' && rules.ritual)) && lists.some((l) => same(l, c.name)))) return false;
  return !alwaysFromFeatures(data, rules.mappings).some((s) => s.classes.length > 0 && keyOf(s.name) === keyOf(spell.name));
}

/**
 * Which of the spells picked for a new character start prepared, by name, and what is said of their number. A class that prepares
 * from its list picked them to prepare: all of them, over the maximum too. A wizard picked them for the book: all where the maximum
 * holds them, else none, as which of them is the player's choice. None for a class that knows its spells. Cantrips and always
 * prepared spells are left out.
 */
export function pickedPrepared(data: unknown, way: ClassSpells, picked: ReadonlyArray<{ name: string; level: number }>, mappings: readonly MappingRow[] = []): { prepared: string[]; count: SpellCount } {
  const always = new Set(alwaysFromFeatures(data, mappings).filter((s) => s.classes.some((c) => same(c, way.name))).map((s) => keyOf(s.name)));
  const names = way.way === 'known' ? [] : [...new Map(picked.filter((s) => s.level > 0 && !always.has(keyOf(s.name))).map((s) => [keyOf(s.name), s.name])).values()];
  const prepared = way.way === 'book' && way.max !== undefined && names.length > way.max ? [] : names;
  return { prepared, count: countOf(prepared.length, way.max, way.why.spells) };
}

// ---------------------------------------------------------------------------
// What a level brings
// ---------------------------------------------------------------------------

/** How many a level gives to take now, and why; `count` is null where no table says. More may be taken, and limitCount says so. */
export interface SpellLimit { count: number | null; why: string }

export interface SpellGain {
  className: string;
  /** The class level reached. */
  level: number;
  way: SpellWay;
  /** Cantrips to learn now. */
  cantrips: SpellLimit;
  /** Spells to learn, or to write into the book; none for a class that prepares from its list. */
  learn: SpellLimit;
  /** Known spells that may be changed for another: one, for the SRD's classes that know their spells. */
  swap: SpellLimit;
  /** For a class that prepares: its maximum now, and by how much it grew. */
  prepare?: { max: number; more: number };
  /** The level of spells this level opens. */
  opens?: number;
  /** Of `learn`, how many may be of any school, for a class of some schools only. */
  anySchool?: number;
  /** What is new, a sentence each. */
  lines: string[];
}

/** The class's own cantrips or levelled spells on the sheet that its table counts: without what features give on top. */
function heldOf(data: unknown, name: string, cantrips: boolean, rules: SpellRules): number {
  const taught = taughtOf(data, rules);
  const given = new Set(taught.filter((t) => !t.classes || t.classes.some((c) => same(c, name))).flatMap((t) => t.names.map(keyOf)));
  const counts = (spell: string) => !cantrips || !given.has(keyOf(spell));
  const all = spellRows(data);
  const rows = all.filter((r) => (r.level === 0) === cantrips && !r.alwaysPrepared && !r.fromChoice && !isArcanum(name, r.level) && counts(String(r.name ?? '')) && isSpellOfClass(data, r, name));
  const typed = cantrips ? list(rec(rec(data).spellcasting).cantrips).filter((n): n is string => typeof n === 'string' && !!n.trim() && counts(n) && isSpellOfClass(data, { name: n }, name)) : [];
  const ways = classSpells(data, rules);
  const way = ways.find((w) => same(w.name, name));
  const more = way ? onTopOf(data, taught, ways, way, cantrips, all.filter((r) => !ways.some((w) => isSpellOfClass(data, r, w.name)))).count : 0;
  return Math.max(0, new Set([...rows.map((r) => keyOf(String(r.name ?? ''))), ...typed.map(keyOf)]).size - more);
}

/**
 * What a level in `className` brings for its spells, from the sheet `before` it and `after` it; null where the class casts nothing at
 * it, and in the 2024 edition. Those that know theirs may catch up where the sheet has fewer than the table, never less than the level
 * itself gives.
 */
export function spellGain(before: unknown, after: unknown, className: string, rules: SpellRules = {}): SpellGain | null {
  const find = (data: unknown) => classSpells(data, rules).find((c) => same(c.name, className));
  const now = find(after);
  if (!now) return null;
  const was = find(before);
  const who = aClass(now.name, now.level);
  const some = who.replace(/ of level \d+$/, '');
  const held = sheetClassLevels(before).some((c) => same(c.name, className));
  const limit = (total: number | undefined, had: number | undefined, cantrips: boolean): SpellLimit => {
    const [one, more] = cantrips ? ['cantrip', 'cantrips'] : ['spell', 'spells'];
    // A class of the library without a number of cantrips has none; without its row nobody knows.
    if (total === undefined) return cantrips && rules.classes?.some((c) => same(c.name, now.name)) ? { count: 0, why: `${who} learns no cantrips.` } : { count: null, why: '' };
    const on = held ? heldOf(before, className, cantrips, rules) : 0;
    const gives = Math.max(0, total - (had ?? 0));
    const count = Math.max(gives, total - on);
    return { count, why: `${who} knows ${counted(total, one, more)}${count > gives ? `, and the sheet has ${on}` : had ? `, ${gives === 0 ? 'as before' : `${gives} more than before`}` : ''}: ${count === 0 ? 'none' : count} to learn now.` };
  };
  const learn: SpellLimit = now.way === 'known' ? limit(now.max, was?.max, false)
    : now.way === 'book' ? { count: was ? 2 : now.book!, why: was ? 'A level adds two spells to the spellbook.' : `A new spellbook holds ${now.book} spells.` }
      : { count: 0, why: `${some} prepares from the whole ${now.name} spell list and learns no single spells.` };
  const swaps = now.way === 'known' && !!was && SPELL_SWAPPERS.has(lower(now.name)) && heldOf(before, className, false, rules) > 0;
  const swap: SpellLimit = swaps ? { count: 1, why: 'One spell you know may be changed for another at each level.' }
    : { count: 0, why: now.way !== 'known' ? `${some} prepares its spells and changes them after a long rest.` : was ? `${some} changes no spell it knows here.` : 'There is no spell to change yet.' };
  const cantrips = limit(now.cantrips, was?.cantrips, true);
  const prepare = now.way !== 'known' && now.max !== undefined ? { max: now.max, more: now.max - (was?.max ?? 0) } : undefined;
  const opens = now.highest > (was?.highest ?? 0) ? now.highest : undefined;
  const lines = [
    ...(opens ? [now.way === 'list' ? `All ${ordinal(opens)}-level spells of the ${now.name} spell list are open now.` : `Spells of ${ordinal(opens)} level are open now.`] : []),
    ...(prepare && prepare.more > 0 ? [was ? `You can prepare ${prepare.more} more: ${counted(prepare.max, 'spell')} in all.` : `You can prepare ${counted(prepare.max, 'spell')}.`] : []),
    ...(learn.count ? [now.way === 'book' ? `Add ${counted(learn.count, 'spell')} to the spellbook.` : `Learn ${counted(learn.count, 'spell')}.`] : []),
    ...(cantrips.count ? [`Learn ${counted(cantrips.count, 'cantrip')}.`] : []),
    ...(swap.count ? [swap.why] : []),
  ];
  return {
    className: now.name, level: now.level, way: now.way, cantrips, learn, swap,
    ...(prepare && { prepare }), ...(opens && { opens }),
    ...(now.schools && { anySchool: Math.max(0, (now.anySchool ?? 0) - (was?.anySchool ?? 0)) }),
    lines,
  };
}

/** What is said once `taken` are taken of what a level gives: more than it gives is `over`, never refused. */
export const limitCount = (limit: SpellLimit, taken: number): SpellCount => countOf(taken, limit.count, limit.why);
