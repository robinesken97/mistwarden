// Added for Mistwarden on 2026-12-25. Duplicated file: keep frontend/src/utils/rules/spellAbility.ts in step.
/**
 * Which ability a spell of a 5E sheet is cast with. SRD 5.1, "Multiclassing",
 * Spellcasting: "Each spell you know and prepare is associated with one of
 * your classes, and you use the spellcasting ability of that class when you
 * cast the spell." The slot it is cast with changes nothing.
 *
 * Every function gives the sheet back with `spellcasting.ability` replaced, to
 * be read by the functions that read any sheet (fifthEditionSpellSaveDC,
 * spellcastingAbilityModifier, ...). A character with at most one casting
 * class, and a spell of the class the sheet names (`spellcasting.class`), keep
 * the sheet's ability, which its owner may have changed by hand. Where the sheet
 * names a class that does not cast yet, its ability is nobody's: the one casting
 * class's own counts.
 */

import {
  ABILITY_KEYS, ANY_CLASS, FIFTH_EDITION_ABILITY_NAMES, castsNotYet, sheetClassLevel, sheetClassLevels, spellcastingAbilityKey, spellcastingAbilityModifier,
  type AbilityKey, type FifthEditionAbilityName,
} from './fifthEdition';
import { innateSpells } from './effects/innate';
import { mappingName, resolveMapping, type MappingRow, type ResolvedMapping } from './effects/resync';
import { baseFeatureName, mappingKeyParts, type FeatureOrigin } from './effects/srdFeatures';
import { collectSheetFeatures, listClassesAt, listSpellsAt, type ListSpell } from '../featureEntries';

/** SRD 5.1, "Spellcasting Ability" of each class. */
const CLASS_ABILITY: Record<string, AbilityKey> = {
  cleric: 'wis', druid: 'wis', ranger: 'wis', wizard: 'int', bard: 'cha', paladin: 'cha', sorcerer: 'cha', warlock: 'cha',
};

/** What a spell says of its ability: a row of `spellcasting.spells`, an innate spell, or nothing (a cantrip kept by name). */
export interface AbilitySpell {
  /** Read only for the lists a feature adds the spell to (joinedSpells). */
  name?: string;
  /** Its own: a feature's, a feat's, or a class's the table above lacks. */
  ability?: AbilityKey;
  class?: string;
  /** The choice that wrote the row, whose key names its class ("class:warlock:pact boon"). */
  fromChoice?: { feature: string };
}
type Lists = readonly string[] | null;

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const lower = (value: unknown): string => (typeof value === 'string' ? value.trim().toLowerCase() : '');
const same = (a: unknown, b: unknown): boolean => lower(a) !== '' && lower(a) === lower(b);
const isKey = (value: unknown): value is AbilityKey => ABILITY_KEYS.includes(value as AbilityKey);

/** The key ("int") of the ability the sheet names for its spellcasting; undefined for none. */
export function sheetSpellAbility(data: unknown): AbilityKey | undefined {
  const name = spellcastingAbilityKey(rec(rec(data).spellcasting).ability);
  return name ? ABILITY_KEYS[FIFTH_EDITION_ABILITY_NAMES.indexOf(name as FifthEditionAbilityName)] : undefined;
}

/** The ability a class casts with; undefined for one the SRD does not name. */
export const classSpellAbility = (name: string): AbilityKey | undefined => CLASS_ABILITY[lower(name)];
const keyOf = (name: FifthEditionAbilityName | undefined): AbilityKey | undefined => (name ? ABILITY_KEYS[FIFTH_EDITION_ABILITY_NAMES.indexOf(name)] : undefined);

export interface CastingClass { name: string; ability: AbilityKey }

/**
 * The character's classes that cast, each with its ability: the sheet's for the
 * class it names, else the class's own (ClassCasting), else the table's, else what a spell row of the class says.
 * shortcut: a paladin or ranger casts from its 2nd level, as in SRD 5.1; from the 1st under the 2024 rules, once the app plays them.
 */
export function castingClasses(data: unknown): CastingClass[] {
  const casting = rec(rec(data).spellcasting);
  const rows = list(casting.spells).map(rec);
  return sheetClassLevels(data).flatMap((c) => {
    if (castsNotYet(c)) return [];
    const { name } = c;
    const said = rows.find((r) => same(r.class, name) && isKey(r.ability))?.ability as AbilityKey | undefined;
    const ability = (same(casting.class, name) ? sheetSpellAbility(data) : undefined) ?? keyOf(c.casting?.spellcastingAbility) ?? classSpellAbility(name) ?? said;
    return ability ? [{ name, ability }] : [];
  });
}

/** Whether the sheet names a class that does not cast yet, beside exactly one that does (`casting`). */
function namesEarly(data: unknown, casting: readonly CastingClass[]): boolean {
  const named = rec(rec(data).spellcasting).class;
  return casting.length === 1 && sheetClassLevels(data).some((c) => same(c.name, named) && castsNotYet(c));
}

/** The class a choice's key names, as the sheet has it: the class itself, or the one with that subclass. */
function choiceClass(data: unknown, feature: string | undefined): string | undefined {
  if (!feature) return undefined;
  const { kind, owner } = mappingKeyParts(feature);
  return kind === 'subclass' ? list(rec(data).classes).map(rec).filter((c) => same(c.subclass, owner)).map((c) => String(c.name))[0] : kind === 'class' ? owner : undefined;
}

/** A spell a feature adds to the spell list of `classes`; `feature` is its mark in a picker. */
export interface JoinedSpell { name: string; feature: string; classes: string[] }

/**
 * The spells the sheet's features add to its classes' spell lists: the block on the entry, else the SRD table's. A class's or a
 * subclass's feature adds to that class, any other's to every class the character casts with. An entry without an origin is read as
 * a class's or subclass's of the sheet where the SRD table has it there.
 */
export const joinedSpells = (data: unknown): JoinedSpell[] => joined(data, listSpellsAt);

/** The whole class lists the features add, the same way: `name` is the class whose list it is. */
export const joinedLists = (data: unknown): JoinedSpell[] => joined(data, listClassesAt);

/** Whether two names are one subclass: a sheet may say more in brackets ("Circle of the Land (Forest)"). */
export const sameSubclass = (a: unknown, b: unknown): boolean => lower(a) !== '' && typeof a === 'string' && typeof b === 'string' && baseFeatureName(a) === baseFeatureName(b);

/**
 * resolveMapping for a subclass as the sheet writes it: a mapping is stored with the name's brackets ("Circle of Moss (UA)"), so the
 * whole name goes first; only where nothing is mapped to it, the name without them ("Circle of the Land (Forest)").
 */
export function resolveOwned(origin: FeatureOrigin, name: string, rows: readonly MappingRow[]): ResolvedMapping | undefined {
  const whole = resolveMapping(origin, name, rows);
  if (origin.kind !== 'subclass' || (whole && !whole.key.startsWith('subclass:*:'))) return whole;
  const plain = baseFeatureName(origin.owner);
  return (plain && plain !== lower(origin.owner) ? resolveMapping({ ...origin, owner: plain }, name, rows) : undefined) ?? whole;
}

/** The classes of the sheet with this subclass. A sheet that keeps no list of classes says none: then its only class. */
export function classesOfSubclass(data: unknown, subclass: string): string[] {
  const held = list(rec(data).classes).map(rec);
  const names = sheetClassLevels(data).map((c) => c.name);
  return held.length || names.length !== 1 ? held.filter((c) => sameSubclass(c.subclass, subclass)).map((c) => String(c.name).trim()) : names;
}

/** A spell a class or subclass feature of the sheet keeps always prepared. */
export interface AlwaysSpell {
  name: string;
  /** The classes of the sheet it is a spell of, those that have reached the group's level. */
  classes: string[];
  /** The feature as the sheet has it ("Domain Spells"), and the class or subclass it is of. */
  feature: string;
  owner: string;
  /** The class level its group comes at, and the spell's own level where the mapping says it. */
  from: number;
  spellLevel?: number;
  /** The option of the feature's choice it comes with (a land of Circle Spells). */
  option?: string;
}

/**
 * The spells the sheet's class and subclass features keep always prepared (`alwaysSpells`, from the level each group comes at), with
 * the class they are a spell of, read from `rows` (the instance's mappings) before the SRD table. An option's (a land's Circle
 * Spells) only where the sheet has picked it, or the feature's entry names it.
 */
export function alwaysFromFeatures(data: unknown, rows: readonly MappingRow[] = []): AlwaysSpell[] {
  const sheetClasses = list(rec(data).classes).map(rec);
  const names = sheetClassLevels(data).map((c) => c.name);
  const owners: FeatureOrigin[] = [
    ...sheetClasses.flatMap((c) => (lower(c.subclass) ? [{ kind: 'subclass' as const, owner: String(c.subclass) }] : [])),
    ...names.map((owner) => ({ kind: 'class' as const, owner })),
  ];
  const features = collectSheetFeatures(data);
  // An instance maps a thousand features and more: only those of a name the sheet has are looked through for each.
  const wanted = new Set(features.map((f) => mappingName(f.name)));
  const mine = rows.filter((r) => wanted.has(lower(r.name)));
  const resolved = (origin: FeatureOrigin, name: string) => resolveOwned(origin, name, mine);
  return features.flatMap((f) => {
    const origin = f.origin ?? owners.find((o) => resolved(o, f.name)?.mapping.alwaysSpells);
    if (origin?.kind !== 'class' && origin?.kind !== 'subclass') return [];
    const found = resolved(origin, f.name);
    if (!found?.mapping.alwaysSpells) return [];
    const classes = origin.kind === 'class' ? names.filter((n) => same(n, origin.owner)) : classesOfSubclass(data, origin.owner);
    const named = (/\(([^()]*)\)\W*$/.exec(f.name)?.[1] ?? '').split(',').map(lower);
    const picked = list(rec(data).choices).map(rec).filter((p) => lower(p.feature) === lower(found.key)).map((p) => lower(p.option));
    return found.mapping.alwaysSpells.filter((g) => g.option === undefined || named.includes(lower(g.option)) || picked.includes(lower(g.option)))
      .flatMap((g) => g.spells.map((name) => ({
        name, classes: classes.filter((c) => sheetClassLevel(data, c) >= g.level), feature: f.name, owner: origin.owner, from: g.level,
        ...(g.spellLevel !== undefined && { spellLevel: g.spellLevel }), ...(g.option !== undefined && { option: g.option }),
      })));
  });
}

/**
 * The always prepared spells with their class, for the class lists. SRD 5.1, Divine Domain: such a spell "is nonetheless a cleric
 * spell for you". An option's and a campaign's own are read off the sheet's rows, which name their class or the choice that wrote them.
 */
function alwaysOnList(data: unknown): Array<{ name: string; classes: string[] }> {
  const names = sheetClassLevels(data).map((c) => c.name);
  const fromFeatures = alwaysFromFeatures(data).filter((s) => s.option === undefined);
  const fromRows = list(rec(rec(data).spellcasting).spells).map(rec).filter((row) => row.alwaysPrepared === true).flatMap((row) => {
    const of = lower(row.class) ? row.class : choiceClass(data, rec(row.fromChoice).feature as string | undefined);
    return [{ name: String(row.name ?? ''), classes: names.filter((n) => same(n, of)) }];
  });
  return [...fromFeatures, ...fromRows];
}

function joined(data: unknown, at_: (spells: readonly ListSpell[], level: number) => string[]): JoinedSpell[] {
  const sheetClasses = list(rec(data).classes).map(rec);
  const names = sheetClassLevels(data).map((c) => c.name);
  const owners: FeatureOrigin[] = [
    ...sheetClasses.flatMap((c) => (lower(c.subclass) ? [{ kind: 'subclass' as const, owner: String(c.subclass) }] : [])),
    ...names.map((owner) => ({ kind: 'class' as const, owner })),
  ];
  const srd = (origin: FeatureOrigin, name: string) => resolveMapping(origin, name, [])?.mapping.listSpells;
  let casting: string[] | undefined;
  return collectSheetFeatures(data).flatMap((f) => {
    const origin = f.origin ?? owners.find((o) => srd(o, f.name));
    const spells = f.listSpells ?? (origin && f.blocksMode?.listSpells !== 'manual' ? srd(origin, f.name) : undefined);
    if (!spells?.length) return [];
    const classes = origin?.kind === 'class' ? names.filter((n) => same(n, origin.owner))
      : origin?.kind === 'subclass' ? sheetClasses.filter((c) => same(c.subclass, origin.owner)).map((c) => String(c.name).trim())
        : (casting ??= castingClasses(data).map((c) => c.name));
    const own = origin?.kind === 'class' || origin?.kind === 'subclass';
    const at = new Map<string, JoinedSpell>();
    for (const c of classes) {
      for (const name of at_(spells, sheetClassLevel(data, own ? c : ANY_CLASS))) {
        const known = at.get(lower(name));
        if (known) known.classes.push(c);
        else at.set(lower(name), { name, feature: f.name, classes: [c] });
      }
    }
    return [...at.values()];
  });
}

/** The class lists a library spell is on for this character: its own (`classes`), those a feature adds it to, and its class's where a feature keeps it always prepared. */
export function spellLists(data: unknown, spell: { name: string; classes?: readonly string[] | null }): string[] {
  const own = spell.classes ?? [];
  const added = [
    ...joinedSpells(data).filter((j) => same(j.name, spell.name)),
    ...joinedLists(data).filter((j) => own.some((o) => same(o, j.name))),
    ...alwaysOnList(data).filter((j) => same(j.name, spell.name)),
  ].flatMap((j) => j.classes);
  return [...own, ...new Set(added.filter((c) => !own.some((o) => same(o, c))))];
}

/** The only one of `classes` whose list has a library spell: the library's own lists first, what the features add only where none of them has it. */
export function listedClass(data: unknown, classes: readonly string[], spell: { name: string; classes?: readonly string[] | null }): string | undefined {
  const on = (lists: readonly string[]) => classes.filter((name) => lists.some((l) => same(l, name)));
  const own = on(spell.classes ?? []);
  const listed = own.length ? own : on(spellLists(data, spell));
  return listed.length === 1 ? listed[0] : undefined;
}

/**
 * The class a spell belongs to, for a character with two or more casting classes: the one its choice or its row
 * names, else the only casting class whose spell list has it (`lists`, the library's; where none has it, what the features add). Undefined where that is unclear.
 * Where the sheet names a class that does not cast yet, the one that does has every spell.
 */
export function spellClass(data: unknown, spell: AbilitySpell, lists?: Lists): string | undefined {
  const casting = castingClasses(data);
  if (namesEarly(data, casting)) return casting[0].name;
  if (casting.length < 2) return undefined;
  const classes = sheetClassLevels(data).map((c) => c.name);
  const named = [choiceClass(data, spell.fromChoice?.feature), spell.class].flatMap((c) => classes.find((name) => same(name, c)) ?? []);
  return named[0] ?? (lists ? listedClass(data, casting.map((c) => c.name), { name: spell.name ?? '', classes: lists }) : undefined);
}

/**
 * Whether a spell row of the sheet is `className`'s: the class it names, else its choice's. One with an ability of its own (a feat's)
 * is no class's. A row that says nothing is its only casting class's, else as `spellClass` reads it, else of the class the sheet names.
 */
export function isSpellOfClass(data: unknown, spell: AbilitySpell, className: string, lists?: Lists): boolean {
  if (lower(spell.class)) return same(spell.class, className);
  if (spell.fromChoice) return same(choiceClass(data, spell.fromChoice.feature), className);
  if (isKey(spell.ability)) return false;
  if (castingClasses(data).length < 2) return true;
  const owner = spellClass(data, spell, lists) ?? rec(rec(data).spellcasting).class;
  return !lower(owner) || same(owner, className);
}

/** The sheet with `ability` as its casting ability. */
function withAbility<T>(data: T, ability: AbilityKey | undefined): T {
  if (!ability || ability === sheetSpellAbility(data)) return data;
  return { ...data, spellcasting: { ...rec(rec(data).spellcasting), ability: FIFTH_EDITION_ABILITY_NAMES[ABILITY_KEYS.indexOf(ability)] } };
}

/** The sheet as it casts this spell: the spell's own ability, else its class's, else the sheet's. */
export function withSpellAbility<T>(data: T, spell: AbilitySpell, lists?: Lists): T {
  if (isKey(spell.ability)) return withAbility(data, spell.ability);
  const name = spellClass(data, spell, lists);
  if (!name || same(rec(rec(data).spellcasting).class, name)) return data;
  return withAbility(data, castingClasses(data).find((c) => same(c.name, name))?.ability);
}

/** The sheet as it casts from an item that asks for the wielder's own ability: the best of its casting classes'. */
export function withBestSpellAbility<T>(data: T): T {
  const casting = castingClasses(data);
  const early = namesEarly(data, casting);
  if (casting.length < 2 && !early) return data;
  const sheets = casting.map((c) => withAbility(data, c.ability));
  return sheets.reduce((best, next) => (spellcastingAbilityModifier(next) > spellcastingAbilityModifier(best) ? next : best), early ? sheets[0] : data);
}

/** A spell of the sheet with the name it is listed by and its library link; `byName` where the library knows it by name alone (a spell a feature gives). */
export interface SheetSpell extends AbilitySpell { name: string; librarySpellId?: string; byName?: string; /** A feature's, castable with a slot too (effects/innate.ts). */ slotsToo?: true; /** A feature's, cast as a ritual (effects/innate.ts). */ ritualOnly?: true }

/** The sheet's own spells a cast may mean, by library id, else by name, those its features give included; empty for one it does not list. */
export function listedSpellsNamed(data: unknown, spell: { name: string; id?: string | null }): SheetSpell[] {
  const casting = rec(rec(data).spellcasting);
  const listed = [...list(casting.spells).map(rec), ...list(casting.cantrips).map((name) => ({ name }))] as unknown as SheetSpell[];
  const linked = spell.id ? listed.filter((s) => s.librarySpellId === spell.id) : [];
  const innate = innateSpells(data).flatMap((s) => (s.spell && same(s.spell, spell.name) ? [{ ability: s.ability, class: s.class, name: s.spell, byName: s.spell, ...(s.slotsToo && { slotsToo: s.slotsToo }), ...(s.ritualOnly && { ritualOnly: s.ritualOnly }) }] : []));
  return [...(linked.length ? linked : listed.filter((s) => same(s.name, spell.name))), ...innate];
}

/** As listedSpellsNamed; a spell the sheet does not list stands for itself. */
export function sheetSpellsNamed(data: unknown, spell: { name: string; id?: string | null }): SheetSpell[] {
  const found = listedSpellsNamed(data, spell);
  return found.length ? found : [{ name: spell.name, ...(spell.id ? { librarySpellId: spell.id } : { byName: spell.name }) }];
}

/**
 * The sheet as it casts a spell known by name only, from those of its spells it may mean and the class lists of each
 * (same order). Where they differ (Darkness of a tiefling and of a warlock) `wanted` says which; the sheet's ability without it.
 */
export function withNamedSpellAbility<T>(data: T, spells: readonly SheetSpell[], lists: ReadonlyArray<Lists | undefined>, wanted?: AbilityKey): T {
  const sheets = spells.map((s, i) => withSpellAbility(data, s, lists[i]));
  const abilities = new Set(sheets.map(sheetSpellAbility));
  return (abilities.size === 1 ? sheets[0] : sheets.find((s) => wanted && sheetSpellAbility(s) === wanted)) ?? data;
}
