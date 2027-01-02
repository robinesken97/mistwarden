// Added for Mistwarden on 2026-12-12. Duplicated directory: see model.ts.
/**
 * Bringing a sheet's features up to the mappings: the instance's own
 * (`FeatureMapping` rows, book data that never enters the repository) before
 * the SRD table in code.
 *
 * - `resolveMapping`: a feature's mapping by where it came from and its name.
 *   The instance's row for `kind:owner:name`, then for `kind:*:name`, then the
 *   SRD table in the same order: instance data always beats code.
 * - `inferOrigin`: where a feature without `origin` came from, read off the
 *   sheet and the library: its classes' features up to their levels, their
 *   subclasses', its species' traits, its background's feature, the feats.
 *   One hit is the origin; none or several leave the feature alone.
 * - `resyncFeatures`: every feature with an origin gets its mapping's blocks
 *   (uses, pool, grant, reroll, rider, effects), each block only where it is
 *   `computed`. A `manual` block is kept as it is. Without a mode, a block the
 *   entry has counts as manual (its owner set it) and a missing one as
 *   computed; a block it writes is marked computed, and where it gives a
 *   feature its origin, the blocks already there are marked manual, so a
 *   second run keeps them too. Counters (`uses.used`, `pool.used`) are kept.
 *   A block the mapping does not have is left as it is.
 * - `mappedEntry`: a feature the level-up or the builder adds, with its
 *   origin and its mapping's blocks, every block it writes computed.
 *
 * SRD effects are not copied onto the sheet: the evaluation reads them from
 * the SRD table (evaluate.ts), so a corrected SRD mapping applies at once.
 * Nor are SRD spells that join a class list (rules/spellAbility.ts joinedSpells).
 * An instance mapping's effects are copied, since the evaluation reads no
 * instance rows. So are those of its items (kind `item`), onto the inventory
 * rows of their names that have none of their own (`withItemEffects`).
 */

import { FIFTH_EDITION_ABILITY_NAMES, FIFTH_EDITION_SKILLS, fifthEditionSaveBreakdown, fifthEditionSkillBreakdown, readLevelFormula, sheetClassLevel, sheetClassLevels, type Breakdown } from '../fifthEdition';
import { fifthEditionInitiativeBreakdown } from '../initiative';
import { collectSheetFeatures, readFeatureEntries, FEATURE_USES_MAX, type FeatureEntry } from '../../featureEntries';
import { formulaValue } from './formula';
import { readEffects, type Effect } from './model';
import { FEATURE_BLOCK_KEYS, SRD_FEATURES, baseFeatureName, itemMappingKey, optionNameParts, type BlocksMode, type FeatureBlockKey, type FeatureMapping, type FeatureOrigin, type MappingUses } from './srdFeatures';

/** One of the instance's mappings (the FeatureMapping table): kind, owner ("*" for any) and name, lower case. */
export interface MappingRow { kind: string; owner: string; name: string; mapping: FeatureMapping }

/** A feature's name as a mapping key holds it: "Sneak Attack (2d6)", "Fighting Style: Great Weapon Fighting", "Hunter's Prey: Colossus Slayer" and "Defensive Tactics: Steel Will" read "sneak attack", "great weapon fighting", "colossus slayer", "steel will". */
export const mappingName = (name: string): string => optionNameParts(name).base;

export interface ResolvedMapping { mapping: FeatureMapping; key: string; from: 'instance' | 'srd' }

/** The mapping of a feature from `origin` named `name`: the instance's row first, then the SRD table; the owner's own before any owner's. */
export function resolveMapping(origin: FeatureOrigin, name: string, rows: readonly MappingRow[]): ResolvedMapping | undefined {
  const n = mappingName(name);
  const keys = [`${origin.kind}:${origin.owner.trim().toLowerCase()}:${n}`, `${origin.kind}:*:${n}`];
  for (const key of keys) {
    const row = rows.find((r) => `${r.kind}:${r.owner}:${r.name}`.toLowerCase() === key);
    if (row) return { mapping: row.mapping, key, from: 'instance' };
  }
  for (const key of keys) if (SRD_FEATURES[key]) return { mapping: SRD_FEATURES[key], key, from: 'srd' };
  return undefined;
}

/** The effects the instance maps to an item of this name (kind `item`, owner "*"), or undefined for none. */
export function mappedItemEffects(name: string, rows: readonly MappingRow[]): Effect[] | undefined {
  const keys = [itemMappingKey(name), `item:*:${baseFeatureName(name)}`];
  return keys.map((key) => rows.find((r) => `${r.kind}:${r.owner}:${r.name}`.toLowerCase() === key)?.mapping.effects).find((e) => e?.length);
}

/** The effects the app has for an item of this name, where the item has none of its own: the instance's mapping, else the SRD's (evaluate.ts reads them in this order too). */
export const builtInItemEffects = (name: string, rows: readonly MappingRow[]): Effect[] => mappedItemEffects(name, rows) ?? SRD_FEATURES[itemMappingKey(name)]?.effects ?? [];

/**
 * An inventory row with the effects the instance maps to its name; the row itself where it has effects of its own or its name
 * none. By the name on the row and nothing else: a row under another name says nothing of what it truly is.
 */
export function withItemEffects<T extends object>(row: T, rows: readonly MappingRow[]): T {
  const { name, effects } = row as { name?: unknown; effects?: unknown };
  if (typeof name !== 'string' || readEffects(effects)) return row;
  const mapped = mappedItemEffects(name, rows);
  return mapped ? { ...row, effects: copy(mapped) } : row;
}

// ── Where a feature came from ──

export interface LibraryFeature { name: string; level: number }
/** What inferOrigin reads of the library: the rows of the names the sheet holds (others are never matched). */
export interface OriginLibrary {
  classes?: Array<{ name: string; features: LibraryFeature[] }>;
  subclasses?: Array<{ name: string; features: LibraryFeature[] }>;
  species?: Array<{ name: string; traits: string[]; subspecies?: Array<{ name: string; traits: string[] }> }>;
  backgrounds?: Array<{ name: string; feature?: string }>;
  feats?: string[];
}

export type InferredOrigin = { origin: FeatureOrigin } | { ambiguous: FeatureOrigin[] } | { none: true };

const lower = (s: unknown): string => (typeof s === 'string' ? s.trim().toLowerCase() : '');
/** The library's name for a feature matches the sheet's: the same base name (2), or "Fighting Style: Archery" under "Fighting Style" (1); 0 for none. */
const matchRank = (sheetName: string, libraryName: string): 0 | 1 | 2 => {
  const a = baseFeatureName(sheetName);
  const b = baseFeatureName(libraryName);
  return !b ? 0 : a === b ? 2 : a.startsWith(`${b}:`) ? 1 : 0;
};

/** The sheet's subclasses, each with the level of its class. */
function sheetSubclasses(sheet: Record<string, unknown>): Array<{ name: string; level: number }> {
  return (Array.isArray(sheet.classes) ? sheet.classes : []).flatMap((raw) => {
    const c = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    return typeof c.subclass === 'string' && c.subclass.trim() && typeof c.level === 'number' ? [{ name: c.subclass.trim(), level: c.level }] : [];
  });
}

/**
 * Where the feature `name` on `sheet` came from, by the library: each hit is
 * a class (up to the sheet's level in it), a subclass, the species (a trait
 * of the species itself is the species', one of the subspecies the sheet's
 * race names is the subspecies'), the background or a feat. The same owner
 * twice (two book versions of a class, a feature at two levels) is one hit.
 */
export function inferOrigin(data: unknown, name: string, library: OriginLibrary): InferredOrigin {
  const sheet = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  const found: Array<{ origin: FeatureOrigin; rank: number }> = [];
  const hit = (origin: FeatureOrigin, rank: number) => {
    const same = found.find((h) => h.origin.kind === origin.kind && lower(h.origin.owner) === lower(origin.owner));
    if (!same) found.push({ origin, rank });
    else {
      same.rank = Math.max(same.rank, rank);
      if (origin.level !== undefined && (same.origin.level === undefined || origin.level < same.origin.level)) same.origin.level = origin.level;
    }
  };
  const leveled = (kind: 'class' | 'subclass', owner: string, upTo: number, features: LibraryFeature[] | undefined) => {
    // A row that came without its features gives none.
    for (const f of features ?? []) if (f.level <= upTo && matchRank(name, f.name)) hit({ kind, owner, level: f.level }, matchRank(name, f.name));
  };
  for (const c of sheetClassLevels(sheet)) {
    for (const row of library.classes ?? []) if (lower(row.name) === lower(c.name)) leveled('class', c.name, c.level, row.features);
  }
  for (const s of sheetSubclasses(sheet)) {
    for (const row of library.subclasses ?? []) if (lower(row.name) === lower(s.name)) leveled('subclass', s.name, s.level, row.features);
  }
  const race = lower(sheet.race);
  if (race) {
    for (const row of library.species ?? []) {
      const sub = (row.subspecies ?? []).find((x) => race === lower(x.name) || race === `${lower(x.name)} ${lower(row.name)}`);
      if (!sub && race !== lower(row.name) && !race.endsWith(` ${lower(row.name)}`)) continue;
      const traitRank = (traits: string[] | undefined) => Math.max(0, ...(traits ?? []).map((t) => matchRank(name, t)));
      if (traitRank(row.traits)) hit({ kind: 'species', owner: row.name }, traitRank(row.traits));
      if (sub && traitRank(sub.traits)) hit({ kind: 'species', owner: sub.name }, traitRank(sub.traits));
    }
  }
  for (const row of library.backgrounds ?? []) {
    if (lower(row.name) === lower(sheet.background) && row.feature && matchRank(name, row.feature)) hit({ kind: 'background', owner: row.name }, matchRank(name, row.feature));
  }
  for (const feat of library.feats ?? []) if (matchRank(name, feat)) hit({ kind: 'feat', owner: feat }, matchRank(name, feat));
  // A name that is another feature's whole name ("Channel Divinity: Preserve Life" of a domain) beats the feature it only starts with ("Channel Divinity" of the class).
  const best = Math.max(0, ...found.map((h) => h.rank));
  const hits = found.filter((h) => h.rank === best).map((h) => h.origin);
  if (hits.length === 1) return { origin: hits[0] };
  return hits.length ? { ambiguous: hits } : { none: true };
}

// ── The blocks ──

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };

/** The count a name's parenthesis gives: "Channel Divinity (2/rest)", "Action Surge (two uses)". */
export function namedUsesCount(name: string): number | undefined {
  const inside = /\(([^)]*)\)\s*$/.exec(name)?.[1].trim().toLowerCase();
  if (!inside) return undefined;
  const m = /^(\d+)\s*\/\s*rest$/.exec(inside) ?? /^(\w+) uses?$/.exec(inside);
  return m ? (Number(m[1]) || WORDS[m[1]]) : undefined;
}

/**
 * The uses a sheet's class level alone decides, whatever the feature's name counts: a base with a class's steps on top
 * (Channel Divinity), on a sheet with that class. Undefined for any other formula or sheet.
 */
export function classLevelUses(max: unknown, sheet: unknown): number | undefined {
  const { sum } = (max ?? {}) as { sum?: unknown };
  const steps = Array.isArray(sum) ? sum.map(readLevelFormula).find((f) => f?.steps) : undefined;
  return steps && sheetClassLevel(sheet, steps.class) > 0 ? formulaValue(max, sheet) : undefined;
}

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
/** Whether the sheet's level in the class the uses count by has made them unlimited (Rage at 20th level): nothing is counted then. */
export function usesUnlimited(uses: Pick<MappingUses, 'max' | 'unlimitedFrom'> | undefined, sheet: unknown): boolean {
  const owner = uses?.unlimitedFrom !== undefined ? readLevelFormula(uses.max)?.class : undefined;
  return owner !== undefined && sheetClassLevel(sheet, owner) >= uses!.unlimitedFrom!;
}

/** Equal as JSON, keys in any order. */
const sorted = (value: unknown): unknown => (Array.isArray(value)
  ? value.map(sorted)
  : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map((k) => [k, sorted((value as Record<string, unknown>)[k])]))
    : value);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

/**
 * What one tracker stands for, as the level-up counts them (featureUses.ts):
 * the base name, or the whole name for uses kept apart (`distinct`, "Mystic
 * Arcanum (7th level)"). A later entry of the same tracker ("Action Surge
 * (two uses)") raises the first one's count and carries no blocks of its own.
 */
export const trackerKey = (name: string, mapping: FeatureMapping): string => (mapping.uses?.distinct ? name.trim().toLowerCase() : baseFeatureName(name));

/**
 * The block `key` of `mapping` as the entry stores it, on this sheet: uses
 * counted (`usesCount` where given, a count the name gives, else the
 * formula), spent uses and pool points kept. Undefined where the mapping has none.
 */
function blockFor(key: FeatureBlockKey, mapping: FeatureMapping, entry: FeatureEntry, sheet: unknown, usesCount?: number): unknown {
  if (key === 'uses') {
    if (!mapping.uses) return undefined;
    const max = Math.min(FEATURE_USES_MAX, classLevelUses(mapping.uses.max, sheet) ?? usesCount ?? namedUsesCount(entry.name) ?? formulaValue(mapping.uses.max, sheet));
    if (max < 1) return undefined;
    const { refill } = mapping.uses;
    const { restsLeft } = entry.uses ?? {};
    return { max, used: Math.min(entry.uses?.used ?? 0, max), recharge: mapping.uses.recharge, ...(refill && { refill }), ...(refill && restsLeft && { restsLeft }) };
  }
  if (key === 'pool') return mapping.pool ? { ...copy(mapping.pool), used: entry.pool?.used ?? 0 } : undefined;
  return mapping[key] === undefined ? undefined : copy(mapping[key]);
}

/**
 * `entry` with the blocks of `resolved` written where they are computed, and
 * each change. `ownBlocksManual` marks the blocks the entry already has as
 * manual first (a feature given its origin now: its blocks were set by hand);
 * `usesCount` is the count its later entries of the same tracker give.
 */
export function applyMapping(
  entry: FeatureEntry, resolved: ResolvedMapping, sheet: unknown, opts: { ownBlocksManual?: boolean; usesCount?: number } = {},
): { entry: FeatureEntry; changed: Array<{ key: FeatureBlockKey; before: unknown; after: unknown }> } {
  const ownBlocksManual = opts.ownBlocksManual === true;
  const modes: BlocksMode = { ...entry.blocksMode };
  if (ownBlocksManual) for (const key of FEATURE_BLOCK_KEYS) if (entry[key] !== undefined && !modes[key]) modes[key] = 'manual';
  const out: FeatureEntry = { ...entry };
  const changed: Array<{ key: FeatureBlockKey; before: unknown; after: unknown }> = [];
  for (const key of FEATURE_BLOCK_KEYS) {
    if ((modes[key] ?? (entry[key] === undefined ? 'computed' : 'manual')) === 'manual') continue;
    if ((key === 'effects' || key === 'listSpells' || key === 'note') && resolved.from === 'srd') continue;
    if (key === 'uses' && usesUnlimited(resolved.mapping.uses, sheet)) {
      const before = entry.uses ?? (modes.uses === 'later' ? 'later' : undefined);
      if (before) changed.push({ key, before, after: undefined });
      delete out.uses;
      modes.uses = 'computed';
      continue;
    }
    const after = blockFor(key, resolved.mapping, entry, sheet, opts.usesCount);
    // A block the mapping lacks may come from elsewhere in the library (a feat row's uses): left as it is.
    if (after === undefined) {
      // shortcut: a mapping that drops its uses again leaves the mark until a count is set by hand; clear it here and in resyncFeatures if that happens.
      // The mark is a change of its own: a re-sync writes only entries that have one.
      if (key === 'uses' && resolved.from === 'instance' && resolved.mapping.uses && !entry.uses && modes.uses !== 'later') {
        modes.uses = 'later';
        changed.push({ key, before: undefined, after: 'later' });
      }
      continue;
    }
    if (!same(entry[key], after)) changed.push({ key, before: entry[key], after });
    (out as unknown as Record<string, unknown>)[key] = after;
    modes[key] = 'computed';
  }
  if (Object.keys(modes).length) out.blocksMode = modes;
  else delete out.blocksMode;
  return { entry: out, changed };
}

/**
 * A feature the level-up or the builder adds, from `origin`: its mapping's
 * blocks written (the instance's `rows` before the SRD table), and every block
 * it carries computed, the ones it came with included (uses the level-up
 * counted, a library feat's): all are the library's. One whose tracker an
 * entry `before` it already holds gets its origin only.
 */
export function mappedEntry(entry: FeatureEntry, origin: FeatureOrigin, rows: readonly MappingRow[], sheet: unknown, before: readonly unknown[] = []): FeatureEntry {
  const modes: BlocksMode = { ...entry.blocksMode };
  for (const key of FEATURE_BLOCK_KEYS) if (entry[key] !== undefined) modes[key] ??= 'computed';
  const own: FeatureEntry = { ...entry, origin, ...(Object.keys(modes).length && { blocksMode: modes }) };
  const resolved = resolveMapping(origin, entry.name, rows);
  if (!resolved) return own;
  const key = trackerKey(entry.name, resolved.mapping);
  if (readFeatureEntries(before).some((e) => trackerKey(e.name, resolved.mapping) === key)) return own;
  return applyMapping(own, resolved, sheet).entry;
}

/**
 * A feature already on the sheet after a level gained: a count of uses the instance's mapping gives (`max` the proficiency bonus)
 * follows the sheet as it is now, spent ones kept, and one it gives only from this level appears. One set or removed by hand
 * stays; a later entry of a tracker `before` it gets none; the SRD table's are the level-up's own (featureUses.ts).
 */
export function recountedUses<T>(entry: T, rows: readonly MappingRow[], sheet: unknown, before: readonly unknown[] = []): T {
  const read = entry && typeof entry === 'object' ? readFeatureEntries([entry])[0] : undefined;
  if (!read?.origin || (read.blocksMode?.uses ?? (read.uses ? 'manual' : 'computed')) === 'manual') return entry;
  const resolved = resolveMapping(read.origin, read.name, rows);
  if (resolved?.from !== 'instance' || !resolved.mapping.uses) return entry;
  const key = trackerKey(read.name, resolved.mapping);
  if (!read.uses && readFeatureEntries(before).some((e) => trackerKey(e.name, resolved.mapping) === key)) return entry;
  if (usesUnlimited(resolved.mapping.uses, sheet)) {
    const { uses: _counted, ...rest } = entry as T & { uses?: unknown };
    return { ...rest, blocksMode: { ...read.blocksMode, uses: 'computed' } } as T;
  }
  const uses = blockFor('uses', resolved.mapping, read, sheet);
  if (uses === undefined) return read.uses || read.blocksMode?.uses === 'later' ? entry : { ...entry, blocksMode: { ...read.blocksMode, uses: 'later' } };
  return same(uses, read.uses) ? entry : { ...entry, uses, blocksMode: { ...read.blocksMode, uses: 'computed' } };
}

// ── The re-sync ──

/** `item`: of the inventory row at `index`, not of a feature. */
export interface ResyncChange { item?: true; index: number; feature: string; key: FeatureBlockKey | 'origin'; before: unknown; after: unknown }
/**
 * A feature left alone, without an origin: none found, several (`candidates`),
 * or its name listed more than once on the sheet (which entry is which cannot
 * be told: a species trait and a feat of one name).
 */
export interface ResyncUnmapped { index: number; feature: string; reason: 'none' | 'ambiguous' | 'repeated'; candidates: FeatureOrigin[] }
/** A save or skill where an effect term is counted beside a typed "Other" that may already hold it. */
export interface OtherConflict { kind: 'save' | 'skill' | 'initiative'; key: string; other: number; effects: string[] }
export interface ResyncResult {
  /** The sheet as it would be: the same object where nothing changes. */
  sheet: unknown;
  changes: ResyncChange[];
  unmapped: ResyncUnmapped[];
  otherConflicts: OtherConflict[];
}

/** The terms after a non-zero "Other" (the effect terms, which withTerms puts last), or none. */
function afterOther(b: Breakdown): { other: number; effects: string[] } | null {
  const i = b.terms.findIndex((t) => t.label === 'Other');
  return i >= 0 && b.terms[i].amount !== 0 && i < b.terms.length - 1 ? { other: b.terms[i].amount, effects: b.terms.slice(i + 1).map((t) => t.label) } : null;
}

/** Every save and skill, and initiative, where an effect term meets a non-zero "Other" on this sheet. */
export function otherConflicts(sheet: unknown): OtherConflict[] {
  const out: OtherConflict[] = [];

  for (const key of FIFTH_EDITION_ABILITY_NAMES) {
    const hit = afterOther(fifthEditionSaveBreakdown(sheet, key));
    if (hit) out.push({ kind: 'save', key, ...hit });
  }
  for (const { key } of FIFTH_EDITION_SKILLS) {
    const hit = afterOther(fifthEditionSkillBreakdown(sheet, key));
    if (hit) out.push({ kind: 'skill', key, ...hit });
  }
  const initiative = afterOther(fifthEditionInitiativeBreakdown(sheet));
  if (initiative) out.push({ kind: 'initiative', key: 'initiative', ...initiative });
  return out;
}

/**
 * The sheet's features brought up to the mappings (the file's head), with
 * what changed, what was left unmapped, and the saves and skills where an
 * effect term meets a typed "Other". Pure; a second run on its result changes
 * nothing. Where something changes, the features are written as the editor
 * writes them (`featuresAndTraits`, the templates' `features` folded in); an
 * entry nothing changes in is kept as stored. An inventory row without effects
 * of its own gets its instance mapping's; one that has some keeps them.
 */
export function resyncFeatures(data: unknown, rows: readonly MappingRow[], library: OriginLibrary): ResyncResult {
  const sheet = data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  const raw: unknown[] = sheet.features !== undefined
    ? collectSheetFeatures(sheet)
    : Array.isArray(sheet.featuresAndTraits) ? sheet.featuresAndTraits : readFeatureEntries(sheet.featuresAndTraits);
  const changes: ResyncChange[] = [];
  const unmapped: ResyncUnmapped[] = [];
  const listed = new Map<string, number>();
  const names = raw.map((stored) => readFeatureEntries([stored])[0]?.name);
  for (const name of names) if (name) listed.set(baseFeatureName(name), (listed.get(baseFeatureName(name)) ?? 0) + 1);
  const next = raw.map((stored, index) => {
    const entry = readFeatureEntries([stored])[0];
    if (!entry) return stored;
    let origin = entry.origin;
    if (!origin) {
      const found = inferOrigin(sheet, entry.name, library);
      const repeated = (listed.get(baseFeatureName(entry.name)) ?? 0) > 1;
      if (repeated || !('origin' in found)) {
        const candidates = 'origin' in found ? [found.origin] : 'ambiguous' in found ? found.ambiguous : [];
        unmapped.push({ index, feature: entry.name, reason: repeated ? 'repeated' : 'ambiguous' in found ? 'ambiguous' : 'none', candidates });
        return stored;
      }
      origin = found.origin;
    }
    const inferred = !entry.origin;
    let resolved = resolveMapping(origin, entry.name, rows);
    // The same tracker as an earlier entry: that one carries the blocks, counted as the highest of them ("Action Surge (two uses)").
    const tracker = resolved && trackerKey(entry.name, resolved.mapping);
    const sameTracker = (name: string | undefined) => !!name && !!resolved && trackerKey(name, resolved.mapping) === tracker;
    if (names.slice(0, index).some(sameTracker)) resolved = undefined;
    const counts = names.filter(sameTracker).map((n) => namedUsesCount(n!)).filter((n): n is number => n !== undefined);
    if (!resolved && !inferred) return stored;
    const applied = resolved
      ? applyMapping({ ...entry, origin }, resolved, sheet, { ownBlocksManual: inferred, usesCount: counts.length ? Math.max(...counts) : undefined })
      : { entry: { ...entry, origin }, changed: [] };
    if (inferred) changes.push({ index, feature: entry.name, key: 'origin', before: undefined, after: origin });
    for (const c of applied.changed) changes.push({ index, feature: entry.name, ...c });
    if (!inferred && applied.changed.length === 0) return stored;
    // An entry stored as an object keeps its other fields; a typed name becomes one.
    const base = stored && typeof stored === 'object' ? (stored as Record<string, unknown>) : { name: entry.name, description: '' };
    const merged: Record<string, unknown> = { ...base };
    // Only the blocks written change: one kept stays as stored, byte for byte.
    for (const key of [...applied.changed.map((c) => c.key), 'origin', 'blocksMode'] as const) {
      if (applied.entry[key] === undefined) delete merged[key];
      else merged[key] = applied.entry[key];
    }
    return merged;
  });
  let out: unknown = data;
  if (changes.length) {
    const { features: _templates, ...rest } = sheet;
    out = { ...rest, featuresAndTraits: next };
  }
  const inventory = Array.isArray(sheet.inventory) ? (sheet.inventory as unknown[]) : [];
  const items = inventory.map((row) => (row && typeof row === 'object' ? withItemEffects(row, rows) : row));
  const filled = items.flatMap((row, index): ResyncChange[] => {
    if (row === inventory[index]) return [];
    const { name, effects } = row as { name: string; effects: unknown };
    return [{ item: true, index, feature: name, key: 'effects', before: undefined, after: effects }];
  });
  if (filled.length) out = { ...(out as object), inventory: items };
  changes.push(...filled);
  return { sheet: out, changes, unmapped, otherConflicts: otherConflicts(out) };
}
