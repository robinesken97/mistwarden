// Added for Mistwarden on 2026-12-18. Duplicated directory: see model.ts.
/**
 * The choice block: a feature that lets a character choose N options from a
 * list (Fighting Style, Eldritch Invocations, Pact Boon, Metamagic, Favored
 * Enemy, Natural Explorer, Draconic Ancestry). Pure, on both sides.
 *
 * - The block (`FeatureChoice`) sits on a feature's mapping as `choice`: the
 *   SRD table in code (srdFeatures.choices.ts) or an instance's own row (the
 *   FeatureMapping table), which may also add options to an SRD list
 *   (`extend`). How many picks: `count`, a number or a class-level formula.
 * - An option is a name. What it does is the mapping of that name, resolved
 *   as any feature's is (resync.ts resolveMapping): an SRD option's effects
 *   are read by the evaluation from the SRD table, an instance option's are
 *   copied onto the entry. Prerequisites are data (`prereq`).
 * - A pick is stored on the sheet in `choices` (an optional field), and
 *   written as a feature entry the existing engine reads: its own entry
 *   ("Fighting Style: Archery", "Agonizing Blast"), or the feature's entry
 *   named for the picks ("Draconic Ancestry (Red)", "Favored Enemy (Beasts,
 *   Undead)"), as res.ts and spellMods.ts already read an ancestry.
 * - `sheetChoices` lists the choices a sheet has, open ones included (fewer
 *   picks than the count: shown again until chosen); `pickChoice`,
 *   `unpickChoice` and `swapChoice` change one; `levelUpChoices` lists what
 *   a new level opens, for the level-up's choice step.
 * - An option whose mapping lets the character pick spells (`learn.pick`:
 *   Pact of the Tome's three cantrips) keeps them on its pick (`spells`),
 *   each also written into the sheet's spells as a row of its own marked
 *   with the pick (`fromChoice`); `learnChoiceSpell` and `forgetChoiceSpell`
 *   change one, and taking the option back takes them. Only the marked row
 *   goes: a cantrip the character knows from anything else stays.
 * - An option may bring always-prepared spells (`alwaysSpells`: a land's
 *   Circle Spells): rows marked `fromChoice`, or, where the class has the
 *   spell already, the flag on that row marked `alwaysFrom`.
 * - An option the sheet lists as a feature without a stored pick (a sheet from
 *   before the choice block) counts as picked (`sheetPicks`); reading writes
 *   nothing, the next change stores it.
 * - `changeChoices` makes a list of changes as one, or none of them (a picker's
 *   whole draft, sent by its Done).
 *
 * Rules references: SRD 5.1, Fighter, Paladin and Ranger (Fighting Style),
 * Champion (Additional Fighting Style), Ranger (Favored Enemy, Natural
 * Explorer), Sorcerer (Metamagic; Draconic Bloodline: Dragon Ancestor),
 * Warlock (Eldritch Invocations, Pact Boon), Dragonborn (Draconic Ancestry).
 */

import { readFeatureEntries, type FeatureEntry } from '../../featureEntries';
import { sheetClassLevel, sheetClassLevels } from '../fifthEdition';
import { isSpellOfClass, type AbilitySpell } from '../spellAbility';
import { replacedFeatures } from './evaluate';
import { formulaValue, sheetTotalLevel } from './formula';
import { imbueRefusal, oneUse, readImbued, withImbued, withoutImbued, type ImbueLimit } from './imbue';
import type { Formula } from './model';
import { applyMapping, mappingName, resolveMapping, type MappingRow } from './resync';
import { SRD_FEATURES, baseFeatureName, mappingKeyParts, readFeatureOrigin, type AlwaysSpells, type FeatureKind, type FeatureMapping, type FeatureOrigin, type LearnSpells } from './srdFeatures';

/** What must hold before an option can be picked. All given parts must hold. */
export interface ChoicePrereq {
  /** The level in the choice's class ("A level prerequisite refers to your level in this class"). */
  level?: number;
  /** Another option picked (any choice), or a feature of that name listed: "Pact of the Blade". */
  option?: string;
  /** A spell the sheet knows, as a cantrip or a spell row: "Eldritch Blast". */
  spell?: string;
}

export interface ChoiceOption {
  name: string;
  prereq?: ChoicePrereq;
  /** The pick takes a text too (Favored Enemy's two humanoid races). */
  detail?: 'required';
}

/** How picks are written as feature entries: each its own entry (`prefix` + name), or the feature's entry named for them all. */
export const CHOICE_WRITES = ['entry', 'suffix'] as const;
export type ChoiceWrite = (typeof CHOICE_WRITES)[number];

/** When a pick may be given up for another: on a level gained in the class, or with a rest ("short": a short or a long one). */
export const CHOICE_SWAPS = ['classLevel', 'shortRest', 'longRest'] as const;
export type ChoiceSwap = (typeof CHOICE_SWAPS)[number];

export interface FeatureChoice {
  /** The feature's name as the sheet shows it: "Eldritch Invocations". */
  name: string;
  /** Picks the character has: a number, or a formula of the class level (Invocations Known). */
  count: Formula;
  options: ChoiceOption[];
  /** One group's options are taken once across every choice of the group ("You can't take a Fighting Style option more than once"). */
  group?: string;
  /** Default `entry`. */
  write?: ChoiceWrite;
  /** For `entry`: the entry's name before the option's: "Fighting Style: ". */
  prefix?: string;
  /**
   * `classLevel`: one option known replaced by another each time the class gains a level (Eldritch Invocations).
   * `shortRest`, `longRest`: chosen again with that rest (Fiendish Resilience), offered in the rest window.
   */
  swap?: ChoiceSwap;
  /** Its options go into items, so many at once (imbue.ts); what each gives an item is its mapping's `imbue`. */
  imbue?: ImbueLimit;
  /** An instance's row only: its options are added to the SRD choice of the same key, its other fields ignored. */
  extend?: true;
}

/** One pick as the sheet stores it (`choices`). */
export interface ChoicePick {
  /** The choice's mapping key: "class:warlock:eldritch invocations". */
  feature: string;
  /** The option's name, lower case. */
  option: string;
  /** The class level it was picked at. */
  level?: number;
  detail?: string;
  /** A swap's: the option it replaced. */
  replaced?: string;
  /** The spells learned through the option (its mapping's `learn.pick`: Pact of the Tome's cantrips), by name, each also in the sheet's spells. */
  spells?: string[];
}

export const CHOICE_PICKS_MAX = 60;
export const CHOICE_TEXT_MAX = 100;
export const CHOICE_SPELLS_MAX = 20;

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const lower = (s: unknown): string => (typeof s === 'string' ? s.trim().toLowerCase() : '');
const optionId = (name: string): string => name.trim().toLowerCase();
/** A pick's spells as stored: names, the first of each, the readable ones. */
const spellNames = (raw: unknown): string[] => (Array.isArray(raw)
  ? raw.flatMap((n) => (typeof n === 'string' && n.trim() ? [n.trim()] : []))
    .filter((n, i, all) => all.findIndex((m) => lower(m) === lower(n)) === i).slice(0, CHOICE_SPELLS_MAX)
  : []);

/** The sheet's picks as stored, each readable one; none for anything else. */
export function readChoicePicks(raw: unknown): ChoicePick[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, CHOICE_PICKS_MAX).flatMap((p) => {
    const r = rec(p);
    if (typeof r.feature !== 'string' || !r.feature.trim() || typeof r.option !== 'string' || !r.option.trim()) return [];
    const level = typeof r.level === 'number' && Number.isInteger(r.level) && r.level >= 1 && r.level <= 20 ? r.level : undefined;
    return [{
      feature: r.feature.trim().toLowerCase(), option: optionId(r.option),
      ...(level !== undefined && { level }),
      ...(typeof r.detail === 'string' && r.detail.trim() && { detail: r.detail.trim() }),
      ...(typeof r.replaced === 'string' && r.replaced.trim() && { replaced: optionId(r.replaced) }),
      ...(spellNames(r.spells).length > 0 && { spells: spellNames(r.spells) }),
    }];
  });
}

// ── The choices a sheet has ──

/** Every mapping with a choice: the SRD table's, an instance row's in its place, or added to it (`extend`). */
export function choiceMappings(rows: readonly MappingRow[]): Array<{ key: string; mapping: FeatureMapping; choice: FeatureChoice }> {
  const out = new Map<string, { key: string; mapping: FeatureMapping; choice: FeatureChoice }>();
  for (const [key, mapping] of Object.entries(SRD_FEATURES)) if (mapping.choice) out.set(key, { key, mapping, choice: mapping.choice });
  for (const row of rows) {
    const choice = row.mapping.choice;
    if (!choice) continue;
    const key = `${row.kind}:${row.owner}:${row.name}`.toLowerCase();
    const srd = out.get(key);
    if (choice.extend && srd) {
      const known = new Set(srd.choice.options.map((o) => optionId(o.name)));
      out.set(key, { ...srd, choice: { ...srd.choice, options: [...srd.choice.options, ...choice.options.filter((o) => !known.has(optionId(o.name)))] } });
    } else if (!choice.extend) {
      out.set(key, { key, mapping: row.mapping, choice });
    }
  }
  return [...out.values()];
}

const listedNames = (sheet: Record<string, unknown>): string[] =>
  [...readFeatureEntries(sheet.featuresAndTraits), ...readFeatureEntries(sheet.features)].map((e) => mappingName(e.name));

/** The class a feature of `kind`/`owner` counts levels in, and that level; undefined where the sheet does not have it. */
function featureClass(sheet: Record<string, unknown>, kind: FeatureKind, owner: string, name: string, level: number | undefined): { className?: string; classLevel: number } | undefined {
  if (kind === 'class' && owner !== '*') {
    if (replacedFeatures(sheet).has(`${owner}:${name}`)) return undefined;
    const classLevel = sheetClassLevel(sheet, owner);
    return classLevel >= (level ?? 1) ? { className: owner, classLevel } : undefined;
  }
  // One of any subclass name (The Fiend, whose name books write in two ways) is had by being listed, below.
  if (kind === 'subclass' && owner !== '*') {
    const row = (Array.isArray(sheet.classes) ? sheet.classes : []).map(rec).find((c) => lower(c.subclass) === owner);
    const classLevel = row && typeof row.level === 'number' ? row.level : 0;
    return row && classLevel >= (level ?? 1) ? { className: lower(row.name), classLevel } : undefined;
  }
  const race = lower(sheet.race);
  const listed = listedNames(sheet).includes(name);
  if (kind === 'species' && (listed || (race && (race === owner || race.split(/\s+/).includes(owner) || race.endsWith(` ${owner}`))))) return { classLevel: sheetTotalLevel(sheet) };
  return listed ? { classLevel: sheetTotalLevel(sheet) } : undefined;
}

/** An option as a choice lists it: whether it can be picked now, and why not; `learn`: the spells it would let the character pick, for a picker that asks for them before it saves. */
export interface ChoiceOptionView { option: string; name: string; available: boolean; unmet: string[]; detail?: 'required'; prereq?: ChoicePrereq; learn?: NonNullable<LearnSpells['pick']> }

/** The spells a picked option lets the character pick (its mapping's `learn.pick`): how many, up to which level (0: cantrips), from which class's list (any where absent), the ones chosen, and how many are still open. */
export interface ChoiceLearnView { count: number; level: number; ritual?: true; list?: string; lists?: string[]; spells: string[]; open: number }

/** A choice as the sheet lists it. `open`: picks still to make (the sheet's "Choose" marker); `over`: picks past the count. */
export interface ChoiceView {
  feature: string;
  name: string;
  className?: string;
  classLevel: number;
  count: number;
  picked: Array<{ option: string; name: string; detail?: string; learn?: ChoiceLearnView }>;
  open: number;
  over: number;
  options: ChoiceOptionView[];
  swap?: ChoiceSwap;
  /**
   * For a choice that replaces an option on a class level (`swap`): whether one may be replaced now, that is a pick made at an
   * earlier class level is known and none was replaced at this one ("when you gain a level in this class").
   */
  swapOpen?: boolean;
  /** For a choice whose options go into items: how many at once, and those that are in one, the oldest first. `index`: the row in the inventory. */
  imbue?: { active: number; items: Array<{ option: string; name: string; item: string; index: number }> };
}

/** Class features that share an option's name, with the level each class has them from: listed bare, one is the class's own and no pick of a Hunter's. */
export const CLASS_OWN_FEATURES: Readonly<Record<string, Readonly<Record<string, number>>>> = { evasion: { rogue: 7, monk: 7 }, 'uncanny dodge': { rogue: 5 } };

/**
 * Whether the listed feature `raw` is `option` of `r`: under the choice's prefix, or bare. A bare one another class or subclass
 * gives, by its origin or by the sheet's levels, is that one's ("Uncanny Dodge" of a rogue 5 beside a Hunter 15).
 */
function isOptionOf(sheet: Record<string, unknown>, r: Resolved, raw: unknown, option: string): boolean {
  const base = mappingName(option);
  const name = baseFeatureName(entryName(raw));
  if (r.choice.prefix && name === `${baseFeatureName(r.choice.prefix)} ${base}`) return true;
  if (mappingName(name) !== base) return false;
  const origin = readFeatureOrigin(rec(raw).origin);
  if (origin) return (origin.kind !== 'class' && origin.kind !== 'subclass') || ['*', lower(origin.owner)].includes(r.owner) || lower(origin.owner) === r.className;
  return name !== base || !Object.entries(CLASS_OWN_FEATURES[base] ?? {}).some(([c, level]) => c !== r.className && sheetClassLevel(sheet, c) >= level);
}

/** The options of `r` the sheet's entries name: each in its own ("Fighting Style: Defense"), or in the feature's ("Favored Enemy (Beasts, Undead)"). */
function listedOptions(sheet: Record<string, unknown>, r: Resolved): Array<{ option: string; detail?: string }> {
  if ((r.choice.write ?? 'entry') === 'entry') {
    const entries = [...readFeatureEntries(sheet.featuresAndTraits), ...readFeatureEntries(sheet.features)];
    return r.choice.options.filter((o) => entries.some((e) => isOptionOf(sheet, r, e, o.name))).map((o) => ({ option: optionId(o.name) }));
  }
  const known = new Set(r.choice.options.map((o) => optionId(o.name)));
  const out: Array<{ option: string; detail?: string }> = [];
  for (const entry of [...readFeatureEntries(sheet.featuresAndTraits), ...readFeatureEntries(sheet.features)]) {
    if (mappingName(entry.name) !== mappingName(r.choice.name)) continue;
    for (const part of /\(([^()]*)\)\W*$/.exec(entry.name)?.[1].split(',') ?? []) {
      const [head, ...rest] = part.split(':');
      const last = out[out.length - 1];
      if (known.has(optionId(head))) out.push({ option: optionId(head), ...(rest.length && { detail: rest.join(':').trim() }) });
      // A detail's own comma ("Humanoids: orcs, goblins").
      else if (last?.detail) last.detail += `, ${part.trim()}`;
    }
  }
  return out;
}

/**
 * The stored picks, and one for every option the sheet lists without a pick (a sheet from before the choice block): in its
 * group's first choice with room, else the first that offers it.
 */
function sheetPicks(sheet: Record<string, unknown>, all: readonly Resolved[]): ChoicePick[] {
  const picks = readChoicePicks(sheet.choices);
  const group = (r: Resolved) => r.choice.group ?? r.key;
  const room = (r: Resolved) => picks.filter((p) => p.feature === r.key).length < countOf(sheet, r);
  for (const r of all) {
    const mates = all.filter((x) => group(x) === group(r));
    for (const { option, detail } of listedOptions(sheet, r)) {
      if (picks.some((p) => p.option === option && mates.some((x) => x.key === p.feature))) continue;
      const offering = mates.filter((x) => x.choice.options.some((o) => optionId(o.name) === option));
      picks.push({ feature: (offering.find(room) ?? offering[0]).key, option, ...(detail && { detail }) });
    }
  }
  return picks;
}

/** Whether the sheet knows a spell by name, as a cantrip or a spell row. */
export function knowsSpell(sheet: Record<string, unknown>, spell: string): boolean {
  const casting = rec(sheet.spellcasting);
  const names = [
    ...(Array.isArray(casting.cantrips) ? casting.cantrips : []),
    ...(Array.isArray(casting.spells) ? casting.spells.map((s) => rec(s).name) : []),
  ];
  return names.some((n) => lower(n) === lower(spell));
}

/** What keeps `option` from being picked on this sheet, in words; empty where nothing does. */
function unmetPrereqs(sheet: Record<string, unknown>, option: ChoiceOption, classLevel: number, picks: readonly ChoicePick[]): string[] {
  const p = option.prereq;
  if (!p) return [];
  const out: string[] = [];
  if (p.level !== undefined && classLevel < p.level) out.push(`level ${p.level}`);
  if (p.option && !picks.some((x) => x.option === optionId(p.option!)) && !listedNames(sheet).includes(mappingName(p.option))) out.push(p.option);
  if (p.spell && !knowsSpell(sheet, p.spell)) out.push(p.spell);
  return out;
}

interface Resolved { key: string; mapping: FeatureMapping; choice: FeatureChoice; kind: FeatureKind; owner: string; className?: string; classLevel: number; more: Formula[] }

function sheetChoiceFeatures(sheet: Record<string, unknown>, rows: readonly MappingRow[]): Resolved[] {
  const more = rows.flatMap((row) => (row.mapping.morePicks
    && featureClass(sheet, row.kind as FeatureKind, lower(row.owner), lower(row.name), row.mapping.level) ? [row.mapping.morePicks] : []));
  return choiceMappings(rows).flatMap(({ key, mapping, choice }) => {
    const { kind, owner, name } = mappingKeyParts(key);
    const has = featureClass(sheet, kind, owner, name, mapping.level);
    return has ? [{ key, mapping, choice, kind, owner, ...has, more: more.filter((m) => lower(m.choice) === key).map((m) => m.count) }] : [];
  });
}

/**
 * Why no option of `r` may be replaced now, or null: one per class level, and only on a level gained, that is while a pick
 * of an earlier class level is known ("when you gain a level in this class"). The view's `swapOpen` and `swapChoice` both read it.
 */
function swapRefusal(r: Resolved, picks: readonly ChoicePick[]): string | null {
  const mine = picks.filter((p) => p.feature === r.key);
  if (mine.some((p) => p.replaced && p.level === r.classLevel)) return `${r.choice.name}: one replaced already at level ${r.classLevel}`;
  if (!mine.some((p) => (p.level ?? 0) < r.classLevel)) return `${r.choice.name}: none known from before level ${r.classLevel} to replace`;
  return null;
}

/** The learn block of a picked option: the spells its mapping lets the character pick, with those it has. */
function learnView(r: Resolved, name: string, pick: ChoicePick, rows: readonly MappingRow[]): ChoiceLearnView | undefined {
  const learn = optionMapping(r, name, rows)?.mapping.learn?.pick;
  if (!learn) return undefined;
  const spells = pick.spells ?? [];
  return { count: learn.count, level: learn.level, ...(learn.ritual && { ritual: learn.ritual }), ...(learn.list && { list: learn.list }), ...(learn.lists && { lists: learn.lists }), spells, open: Math.max(0, learn.count - spells.length) };
}

/** The picks a choice has: its own count, and what other features of the sheet add (`morePicks`). */
const countOf = (sheet: Record<string, unknown>, r: Resolved): number =>
  Math.max(0, Math.floor([r.choice.count, ...r.more].reduce<number>((sum, f) => sum + formulaValue(f, sheet), 0)));

const inventoryOf = (sheet: Record<string, unknown>): Array<Record<string, unknown>> => (Array.isArray(sheet.inventory) ? sheet.inventory.map(rec) : []);

/** The rows that hold an option of this choice, the oldest first. */
const imbuedRows = (sheet: Record<string, unknown>, feature: string) => inventoryOf(sheet).flatMap((row, index) => {
  const imbued = readImbued(row);
  return imbued?.feature === feature ? [{ row, index, imbued }] : [];
}).sort((a, b) => a.imbued.order - b.imbued.order);

/** The sheet without the options of `feature` that are in an item and not in `picks` any more. */
function withoutLostImbued(sheet: Record<string, unknown>, feature: string, picks: readonly ChoicePick[]): Record<string, unknown> {
  const lost = new Set(imbuedRows(sheet, feature).filter(({ imbued }) => !picks.some((p) => p.feature === feature && p.option === imbued.option)).map((r) => r.index));
  return lost.size === 0 ? sheet : { ...sheet, inventory: inventoryOf(sheet).map((row, i) => (lost.has(i) ? withoutImbued(row) : row)) };
}

function viewOf(sheet: Record<string, unknown>, r: Resolved, all: readonly Resolved[], picks: readonly ChoicePick[], rows: readonly MappingRow[]): ChoiceView {
  const count = countOf(sheet, r);
  const mine = picks.filter((p) => p.feature === r.key);
  const byId = new Map(r.choice.options.map((o) => [optionId(o.name), o]));
  // Options of the same group taken by another choice of the sheet.
  const groupKeys = r.choice.group ? all.filter((x) => x.choice.group === r.choice.group).map((x) => x.key) : [r.key];
  const taken = new Set(picks.filter((p) => groupKeys.includes(p.feature)).map((p) => p.option));
  const full = mine.length >= count;
  return {
    feature: r.key,
    name: r.choice.name,
    ...(r.className && { className: r.className }),
    classLevel: r.classLevel,
    count,
    picked: mine.map((p) => {
      const name = byId.get(p.option)?.name ?? p.option;
      const learn = learnView(r, name, p, rows);
      return { option: p.option, name, ...(p.detail && { detail: p.detail }), ...(learn && { learn }) };
    }),
    open: Math.max(0, count - mine.length),
    over: Math.max(0, mine.length - count),
    options: r.choice.options.filter((o) => !mine.some((p) => p.option === optionId(o.name))).map((o) => {
      const unmet = unmetPrereqs(sheet, o, r.classLevel, picks);
      if (taken.has(optionId(o.name))) unmet.push('taken already');
      const learn = optionMapping(r, o.name, rows)?.mapping.learn?.pick;
      return { option: optionId(o.name), name: o.name, available: unmet.length === 0 && !full, unmet, ...(o.detail && { detail: o.detail }), ...(o.prereq && { prereq: o.prereq }), ...(learn && { learn }) };
    }),
    ...(r.choice.swap && {
      swap: r.choice.swap,
      ...(r.choice.swap === 'classLevel' && { swapOpen: swapRefusal(r, picks) === null }),
    }),
    ...(r.choice.imbue && {
      imbue: {
        active: Math.max(0, Math.floor(formulaValue(r.choice.imbue.active, sheet))),
        items: imbuedRows(sheet, r.key).map(({ row, index, imbued }) => ({ option: imbued.option, name: imbued.name, item: String(row.name), index })),
      },
    }),
  };
}

/** Every choice the sheet has, by the instance's `rows` and the SRD table; one with `open` > 0 is still to make. */
export function sheetChoices(data: unknown, rows: readonly MappingRow[]): ChoiceView[] {
  const sheet = rec(data);
  const all = sheetChoiceFeatures(sheet, rows);
  const picks = sheetPicks(sheet, all);
  return all.map((r) => viewOf(sheet, r, all, picks, rows));
}

/** The choices a rest of `kind` lets the character make again: those that say so and have a pick. */
export const restSwaps = (views: readonly ChoiceView[], kind: 'short' | 'long'): ChoiceView[] =>
  views.filter((v) => v.picked.length > 0 && (v.swap === 'shortRest' || (v.swap === 'longRest' && kind === 'long')));

// ── Picking ──

export type ChoiceResult = { ok: true; sheet: Record<string, unknown>; view: ChoiceView; learn?: LearnSpells } | { ok: false; error: string };

// A refusal is a sentence the picker shows as it stands (rules §6: it ends with a period).
const refuse = (error: string): ChoiceResult => ({ ok: false, error: `${error}.` });

/** The sheet's features as an array the editor writes: a typed list becomes entries. */
const featureList = (sheet: Record<string, unknown>): unknown[] =>
  (Array.isArray(sheet.featuresAndTraits) ? [...sheet.featuresAndTraits] : readFeatureEntries(sheet.featuresAndTraits));
const entryName = (raw: unknown): string => (typeof raw === 'string' ? raw : typeof rec(raw).name === 'string' ? (rec(raw).name as string) : '');
/** A detail as written in a name: no parenthesis, so the name's own still reads. */
const plainDetail = (detail: string): string => detail.replace(/[()]/g, '').trim();

/** A further entry of a suffix choice's feature without the option taken back (listed, it would count as picked again), its other words kept. */
function unlisted(raw: unknown, r: Resolved, removed: string): unknown {
  const name = entryName(raw);
  const listed = /\s*\(([^()]*)\)\W*$/.exec(name);
  if (!listed || mappingName(name) !== mappingName(r.choice.name)) return raw;
  const known = new Set(r.choice.options.map((o) => optionId(o.name)));
  const parts = listed[1].split(',');
  let itsDetail = false;
  const kept = parts.filter((part) => {
    const [head, ...rest] = part.split(':');
    // The removed option's own comma goes with it ("Humanoids: orcs, goblins").
    if (!known.has(optionId(head))) return !itsDetail;
    const gone = optionId(head) === optionId(removed);
    itsDetail = gone && rest.length > 0;
    return !gone;
  });
  if (kept.length === parts.length) return raw;
  const left = name.slice(0, listed.index) + (kept.length ? ` (${kept.join(',').trim()})` : '');
  return typeof raw === 'string' ? left : { ...rec(raw), name: left };
}

/** The option's mapping: by the choice's owner first, then any class's ("class:*:archery" for the Champion's second style). */
function optionMapping(r: Resolved, name: string, rows: readonly MappingRow[]) {
  return resolveMapping({ kind: r.kind, owner: r.className ?? r.owner }, name, rows)
    ?? resolveMapping({ kind: r.kind, owner: r.owner }, name, rows)
    ?? resolveMapping({ kind: 'class', owner: '*' }, name, rows);
}

/** The features list with the picks of `r` written: the option's own entry added, or the feature's entry named for its picks. */
function writeFeatures(sheet: Record<string, unknown>, r: Resolved, picks: readonly ChoicePick[], rows: readonly MappingRow[], change: { add?: ChoiceOption; remove?: ChoiceOption; detail?: string }): unknown[] {
  const list = featureList(sheet);
  const origin: FeatureOrigin = { kind: r.kind, owner: r.className && r.kind === 'class' ? r.className : r.owner, ...(r.kind !== 'species' && { level: r.classLevel }) };
  if ((r.choice.write ?? 'entry') === 'entry') {
    // Every entry naming the option, typed with the prefix or without: one left would count as picked again.
    if (change.remove) return list.filter((raw) => !isOptionOf(sheet, r, raw, change.remove!.name));
    // No entry of that name is listed here: a listed one counts as picked (sheetPicks) and is refused before.
    if (change.add) {
      const entry: FeatureEntry = { name: `${r.choice.prefix ?? ''}${change.add.name}`, description: '', origin };
      const resolved = optionMapping(r, change.add.name, rows);
      list.push(resolved ? applyMapping(entry, resolved, sheet).entry : entry);
    }
    return list;
  }
  const mine = picks.filter((p) => p.feature === r.key);
  const byId = new Map(r.choice.options.map((o) => [optionId(o.name), o.name]));
  const names = mine.map((p) => `${byId.get(p.option) ?? p.option}${p.detail ? `: ${plainDetail(p.detail)}` : ''}`);
  const base = mappingName(r.choice.name);
  const at = list.findIndex((raw) => mappingName(entryName(raw)) === base);
  // What was typed into the entry beside its options stays: its parts that name none and are no piece of a pick's text (the
  // one taken back too, `change.detail`).
  const texts = [...mine.map((p) => p.detail), change.detail].flatMap((d) => plainDetail(d ?? '').split(',')).map((t) => t.trim());
  const before = at < 0 ? '' : entryName(list[at]);
  const typed = (/\(([^()]*)\)\W*$/.exec(before)?.[1].split(',') ?? []).map((part) => part.trim())
    .filter((part) => part && !byId.has(optionId(part.split(':')[0])) && !texts.includes(part));
  const parts = [...names, ...typed];
  const name = parts.length ? `${r.choice.name} (${parts.join(', ')})` : r.choice.name;
  const own = at < 0 ? list.push({ name, description: '', origin }) - 1 : at;
  if (at >= 0) list[at] = typeof list[at] === 'string' ? { name, description: '' } : { ...rec(list[at]), name };
  return change.remove ? list.map((raw, i) => (i === own ? raw : unlisted(raw, r, change.remove!.name))) : list;
}

function findChoice(sheet: Record<string, unknown>, rows: readonly MappingRow[], feature: string): { r: Resolved; all: Resolved[] } | undefined {
  const all = sheetChoiceFeatures(sheet, rows);
  const r = all.find((x) => x.key === feature.trim().toLowerCase());
  return r && { r, all };
}

/** What may go wrong with picking `option` for `r`, or null: in the list, not picked, not taken in its group, its prerequisites met, room left. */
function pickRefusal(sheet: Record<string, unknown>, r: Resolved, all: readonly Resolved[], picks: readonly ChoicePick[], rows: readonly MappingRow[], option: string, detail: string | undefined): string | null {
  const view = viewOf(sheet, r, all, picks, rows);
  const id = optionId(option);
  if (view.picked.some((p) => p.option === id)) return `${view.picked.find((p) => p.option === id)!.name} is picked already`;
  const o = view.options.find((x) => x.option === id);
  if (!o) return `${option} is not an option of ${r.choice.name}`;
  // 'taken already' is no prerequisite: it reads "is taken already", the others "needs ...".
  const needs = o.unmet.filter((u) => u !== 'taken already');
  const faults = [needs.length > 0 && `needs ${needs.join(', ')}`, needs.length < o.unmet.length && 'is taken already'].filter(Boolean);
  if (faults.length) return `${o.name} ${faults.join(' and ')}`;
  if (view.open === 0) return `${r.choice.name} has ${view.count === 0 ? 'no picks at this level' : 'no picks left'}`;
  if (o.detail === 'required' && !detail?.trim()) return `${o.name} needs a text`;
  return null;
}

/** The sheet with one more pick of `feature` (a choice key), its mechanics written as a feature entry; or why not. */
export function pickChoice(data: unknown, rows: readonly MappingRow[], input: { feature: string; option: string; detail?: string }, lists?: SpellListsOf): ChoiceResult {
  const sheet = rec(data);
  const found = findChoice(sheet, rows, input.feature);
  if (!found) return refuse(`The character has no choice ${input.feature}`);
  const { r, all } = found;
  const picks = sheetPicks(sheet, all);
  const why = pickRefusal(sheet, r, all, picks, rows, input.option, input.detail);
  if (why) return refuse(why);
  const option = r.choice.options.find((o) => optionId(o.name) === optionId(input.option))!;
  const detail = input.detail?.trim().slice(0, CHOICE_TEXT_MAX);
  const pick: ChoicePick = { feature: r.key, option: optionId(option.name), level: Math.min(20, Math.max(1, r.classLevel)), ...(option.detail && detail && { detail }) };
  const nextPicks = [...picks, pick];
  const next = { ...sheet, ...withAlwaysSpells(sheet, r, pick, lists), choices: nextPicks, featuresAndTraits: writeFeatures(sheet, r, nextPicks, rows, { add: option }) };
  const learn = optionMapping(r, option.name, rows)?.mapping.learn;
  return { ok: true, sheet: next, view: viewOf(next, r, all, nextPicks, rows), ...(learn && { learn }) };
}

/** The sheet with the pick of `option` for `feature` taken back, its entry with it; refused while another pick needs it. */
export function unpickChoice(data: unknown, rows: readonly MappingRow[], input: { feature: string; option: string }): ChoiceResult {
  const sheet = rec(data);
  const found = findChoice(sheet, rows, input.feature);
  if (!found) return refuse(`The character has no choice ${input.feature}`);
  const { r, all } = found;
  const picks = sheetPicks(sheet, all);
  const id = optionId(input.option);
  const at = picks.findIndex((p) => p.feature === r.key && p.option === id);
  if (at < 0) return refuse(`${input.option} is not picked for ${r.choice.name}`);
  // Another pick whose prerequisite this is.
  const needs = all.flatMap((x) => picks.filter((p) => p.feature === x.key).map((p) => x.choice.options.find((o) => optionId(o.name) === p.option)))
    .filter((o): o is ChoiceOption => !!o && !!o.prereq?.option && optionId(o.prereq.option) === id);
  if (needs.length) return refuse(`${needs.map((o) => o.name).join(', ')} needs ${input.option}: take ${needs.length > 1 ? 'those' : 'it'} back first`);
  const option = r.choice.options.find((o) => optionId(o.name) === id) ?? { name: input.option };
  const nextPicks = picks.filter((_, i) => i !== at);
  // The spells learned through the option go with it (the Book of Shadows' cantrips with Pact of the Tome): the rows it wrote.
  // An entry of the old `features` field would count as the pick again: it goes, or no longer lists it.
  const old = !Array.isArray(sheet.features) ? {} : { features: (r.choice.write ?? 'entry') === 'entry'
    ? sheet.features.filter((raw) => !isOptionOf(sheet, r, raw, option.name))
    : sheet.features.map((raw) => unlisted(raw, r, option.name)) };
  const next = { ...sheet, ...old, ...withoutPickSpells(sheet, picks[at], [...(picks[at].spells ?? []), ...alwaysSpellsOf(r, picks[at].option).flatMap((g) => g.spells)]), choices: nextPicks, featuresAndTraits: writeFeatures(sheet, r, nextPicks, rows, { remove: option, detail: picks[at].detail }) };
  const freed = withoutLostImbued(next, r.key, nextPicks);
  return { ok: true, sheet: freed, view: viewOf(freed, r, all, nextPicks, rows) };
}

/**
 * The sheet with option `out` of `feature` replaced by `option`, for a choice that allows it (Eldritch Invocations:
 * "when you gain a level in this class, you can choose one of the invocations you know and replace it with another
 * invocation that you could learn at that level"): one swap per class level, on a level gained (a pick of an earlier class
 * level is known), the new option's prerequisites met at it.
 */
export function swapChoice(data: unknown, rows: readonly MappingRow[], input: { feature: string; out: string; option: string; detail?: string }, lists?: SpellListsOf): ChoiceResult {
  const sheet = rec(data);
  const found = findChoice(sheet, rows, input.feature);
  if (!found) return refuse(`The character has no choice ${input.feature}`);
  const { r, all } = found;
  if (r.choice.swap !== 'classLevel') return refuse(`${r.choice.name} options are not replaced`);
  const notNow = swapRefusal(r, sheetPicks(sheet, all));
  if (notNow) return refuse(notNow);
  if (optionId(input.out) === optionId(input.option)) return refuse('An option is replaced by another');
  const taken = unpickChoice(sheet, rows, { feature: input.feature, option: input.out });
  if (!taken.ok) return taken;
  const given = pickChoice(taken.sheet, rows, { feature: input.feature, option: input.option, detail: input.detail }, lists);
  if (!given.ok) return given;
  const picks = readChoicePicks(given.sheet.choices);
  picks[picks.length - 1] = { ...picks[picks.length - 1], replaced: optionId(input.out) };
  const next = { ...given.sheet, choices: picks };
  // The view read again: the swap is made at this level, so none is open.
  return { ...given, sheet: next, view: viewOf(next, r, all, picks, rows) };
}

// ── Spells a pick lets the character learn ──

/** The pick a spell row was written for (`FifthEditionSpell.fromChoice`): taking the pick or the spell back removes that row, no other. */
export interface ChoiceSpellSource { feature: string; option: string }

/** A spell as the library has it, for a pick's `learn`: what the server read for the id the client sent. */
export interface LearnedSpell { name: string; level: number; classes?: readonly string[]; ritual?: boolean; concentration?: boolean; librarySpellId?: string }

/**
 * The sheet's spellcasting with the rows the pick wrote for `names` taken out: only a spell row marked with this pick
 * (`fromChoice`). A cantrip typed by name, a row of a class, a species or a feat, or one of another pick is never taken out;
 * a class's row the pick made always prepared (`alwaysFrom`) loses that alone.
 */
function withoutPickSpells(sheet: Record<string, unknown>, pick: ChoiceSpellSource, names: readonly string[]): { spellcasting?: Record<string, unknown> } {
  const casting = rec(sheet.spellcasting);
  if (!names.length || !Array.isArray(casting.spells)) return {};
  const ours = (row: unknown, mark: 'fromChoice' | 'alwaysFrom') => {
    const from = rec(rec(row)[mark]);
    return lower(from.feature) === pick.feature && lower(from.option) === pick.option && names.some((n) => lower(n) === lower(rec(row).name));
  };
  if (!casting.spells.some((row) => ours(row, 'fromChoice') || ours(row, 'alwaysFrom'))) return {};
  return { spellcasting: { ...casting, spells: casting.spells.filter((row) => !ours(row, 'fromChoice')).map((row: unknown) => {
    if (!ours(row, 'alwaysFrom')) return row;
    const { alwaysPrepared: _flag, alwaysFrom: _mark, ...rest } = rec(row);
    return rest;
  }) } };
}

/** The always-prepared spells an option of a choice brings (`alwaysSpells` with an `option`: a land's Circle Spells), at every level. */
const alwaysSpellsOf = (r: Resolved, option: string): AlwaysSpells[] => (r.mapping.alwaysSpells ?? []).filter((g) => g.option !== undefined && optionId(g.option) === option);

/** The class lists a spell is on, by its name: the library's, for a row that does not say whose it is. */
export type SpellListsOf = (name: string) => readonly string[] | undefined;

/**
 * The sheet's spell rows with `given` always prepared: the class's own row of the spell where it has one, marked with the pick
 * (`alwaysFrom`) where one gives it, else a row of its own, also beside another class's. A cantrip stays as it is. For a pick
 * and for the level-up (frontend utils/levelUp.ts).
 */
export function withAlwaysPrepared(data: unknown, given: ReadonlyArray<{ name: string; class?: string; fromChoice?: ChoiceSpellSource }>, lists?: SpellListsOf): unknown[] {
  const casting = rec(rec(data).spellcasting);
  const cantrips = new Set((Array.isArray(casting.cantrips) ? casting.cantrips : []).map(lower));
  const spells: unknown[] = Array.isArray(casting.spells) ? [...casting.spells] : [];
  for (const row of given) {
    if (cantrips.has(lower(row.name))) continue;
    const at = spells.findIndex((s) => lower(rec(s).name) === lower(row.name) && (!row.class || isSpellOfClass(data, rec(s) as AbilitySpell, row.class, lists?.(row.name))));
    const own = rec(spells[at]);
    if (at < 0) spells.push(row);
    else if (own.level !== 0 && own.alwaysPrepared !== true) spells[at] = { ...own, alwaysPrepared: true, ...(row.fromChoice && { alwaysFrom: row.fromChoice }) };
  }
  return spells;
}

/** The sheet without the always-prepared spells of an option picked that come at a higher class level than it has: a level taken back. */
export function withoutLaterSpells<T>(data: T, rows: readonly MappingRow[]): T {
  let sheet = rec(data);
  for (const r of sheetChoiceFeatures(sheet, rows)) {
    for (const option of new Set((r.mapping.alwaysSpells ?? []).flatMap((g) => (g.option === undefined ? [] : [optionId(g.option)])))) {
      sheet = { ...sheet, ...withoutPickSpells(sheet, { feature: r.key, option }, alwaysSpellsOf(r, option).filter((g) => g.level > r.classLevel).flatMap((g) => g.spells)) };
    }
  }
  return sheet as T;
}

/** The sheet's spellcasting with those spells up to the class level reached, so that taking the pick back takes them. A later level's come with the level-up. */
function withAlwaysSpells(sheet: Record<string, unknown>, r: Resolved, pick: ChoicePick, lists?: SpellListsOf): { spellcasting?: Record<string, unknown> } {
  const given = alwaysSpellsOf(r, pick.option).filter((g) => g.level <= r.classLevel).flatMap((g) => g.spells.map((name) => ({
    level: g.spellLevel ?? 1, name, prepared: false, alwaysPrepared: true, ritual: false, concentration: false,
    ...(r.className && { class: className(sheet, r.className) }), fromChoice: { feature: r.key, option: pick.option },
  })));
  return given.length === 0 ? {} : { spellcasting: { ...rec(sheet.spellcasting), spells: withAlwaysPrepared(sheet, given, lists) } };
}
/** A class as the sheet writes it. */
const className = (sheet: Record<string, unknown>, name: string): string => sheetClassLevels(sheet).find((c) => lower(c.name) === name)?.name ?? name;

/** The pick of `option` for a choice, with its learn block; or why there is none. */
function learningPick(sheet: Record<string, unknown>, rows: readonly MappingRow[], input: { feature: string; option: string }):
  { r: Resolved; all: Resolved[]; picks: ChoicePick[]; at: number; name: string; learn: NonNullable<LearnSpells['pick']>; ability?: LearnSpells['ability'] } | { error: string } {
  const found = findChoice(sheet, rows, input.feature);
  if (!found) return { error: `The character has no choice ${input.feature}` };
  const { r, all } = found;
  const picks = sheetPicks(sheet, all);
  const at = picks.findIndex((p) => p.feature === r.key && p.option === optionId(input.option));
  if (at < 0) return { error: `${input.option} is not picked for ${r.choice.name}` };
  const name = r.choice.options.find((o) => optionId(o.name) === picks[at].option)?.name ?? input.option;
  const whole = optionMapping(r, name, rows)?.mapping.learn;
  const learn = whole?.pick;
  if (!learn) return { error: `${name} lets the character pick no spells` };
  return { r, all, picks, at, name, learn, ability: whole.ability };
}

/**
 * The sheet with one more spell learned through a picked option (Pact of the Tome: "choose three cantrips from any class's
 * spell list"): written into the sheet's spells as a row of its own, a cantrip too (level 0), linked to the library and
 * marked with the pick (`fromChoice`), and kept on the pick. Refused past the count, above the level, off the list the
 * mapping names, or known already (the pick never claims a spell the character has from elsewhere).
 */
export function learnChoiceSpell(data: unknown, rows: readonly MappingRow[], input: { feature: string; option: string; spell: LearnedSpell }): ChoiceResult {
  const sheet = rec(data);
  const found = learningPick(sheet, rows, input);
  if ('error' in found) return refuse(found.error);
  const { r, all, picks, at, name, learn, ability } = found;
  const spell = input.spell;
  const what = learn.level === 0 ? 'cantrips' : 'spells';
  const mine = picks[at].spells ?? [];
  if (mine.some((n) => lower(n) === lower(spell.name))) return refuse(`${spell.name} is chosen already`);
  if (spell.level > learn.level) return refuse(learn.level === 0 ? `${spell.name} is not a cantrip` : `${spell.name} is above level ${learn.level}`);
  if (learn.ritual && !spell.ritual) return refuse(`${spell.name} is no ritual`);
  const lists = learn.list ? [learn.list] : learn.lists;
  if (lists && !(spell.classes ?? []).some((c) => lists.some((l) => lower(c) === lower(l)))) return refuse(`${spell.name} is not on the ${lists.join(' or ')} spell list`);
  if (knowsSpell(sheet, spell.name)) return refuse(`${spell.name} is known already`);
  if (mine.length >= learn.count) return refuse(`${name} has all ${learn.count} ${what}`);
  const casting = rec(sheet.spellcasting);
  const fromChoice: ChoiceSpellSource = { feature: r.key, option: picks[at].option };
  const spellcasting = {
    ...casting,
    spells: [...(Array.isArray(casting.spells) ? casting.spells : []), {
      level: spell.level, name: spell.name, prepared: false, ...(learn.alwaysPrepared && spell.level > 0 && { alwaysPrepared: true }), ritual: spell.ritual ?? false, concentration: spell.concentration ?? false,
      ...(spell.librarySpellId && { librarySpellId: spell.librarySpellId }), fromChoice, ...(ability && { ability }),
    }],
  };
  const nextPicks = picks.map((p, i) => (i === at ? { ...p, spells: [...mine, spell.name] } : p));
  const next = { ...sheet, spellcasting, choices: nextPicks };
  return { ok: true, sheet: next, view: viewOf(next, r, all, nextPicks, rows) };
}

/** The sheet with a spell learned through a picked option taken back, from the pick and from the sheet's spells. */
export function forgetChoiceSpell(data: unknown, rows: readonly MappingRow[], input: { feature: string; option: string; spell: string }): ChoiceResult {
  const sheet = rec(data);
  const found = learningPick(sheet, rows, input);
  if ('error' in found) return refuse(found.error);
  const { r, all, picks, at, name } = found;
  const mine = picks[at].spells ?? [];
  const known = mine.find((n) => lower(n) === lower(input.spell));
  if (!known) return refuse(`${input.spell} is not chosen for ${name}`);
  const left = mine.filter((n) => n !== known);
  const nextPicks = picks.map((p, i) => {
    if (i !== at) return p;
    const { spells: _gone, ...rest } = p;
    return left.length ? { ...rest, spells: left } : rest;
  });
  const next = { ...sheet, ...withoutPickSpells(sheet, picks[at], [known]), choices: nextPicks };
  return { ok: true, sheet: next, view: viewOf(next, r, all, nextPicks, rows) };
}

// ── Several changes as one ──

/** One change to a choice: pick an option, take one back, replace one, learn a spell through a picked option (as the library has it) or forget one. */
export type ChoiceStep =
  | { action: 'pick'; feature: string; option: string; detail?: string }
  | { action: 'unpick'; feature: string; option: string }
  | { action: 'swap'; feature: string; out: string; option: string; detail?: string }
  | { action: 'learn'; feature: string; option: string; spell: LearnedSpell }
  | { action: 'forget'; feature: string; option: string; spell: string };

/** The sheet with every step made in order, each held to its own rules on what the ones before it left; the first refusal refuses them all. `lists`: the library's class lists. */
export function changeChoices(data: unknown, rows: readonly MappingRow[], steps: readonly [ChoiceStep, ...ChoiceStep[]], lists?: SpellListsOf): ChoiceResult {
  const make = (sheet: unknown, step: ChoiceStep): ChoiceResult => {
    switch (step.action) {
      case 'pick': return pickChoice(sheet, rows, step, lists);
      case 'unpick': return unpickChoice(sheet, rows, step);
      case 'swap': return swapChoice(sheet, rows, step, lists);
      case 'learn': return learnChoiceSpell(sheet, rows, step);
      case 'forget': return forgetChoiceSpell(sheet, rows, step);
    }
  };
  const [first, ...rest] = steps;
  return rest.reduce<ChoiceResult>((done, step) => (done.ok ? make(done.sheet, step) : done), make(data, first));
}

// ── Options in items ──

/**
 * The sheet with a picked option put into an item (`item`: its place in the inventory and its name, as the asker sees them),
 * one of the feature's uses spent where it counts any; or, without an item, taken out of the one it is in, for nothing.
 */
export function imbueItem(data: unknown, rows: readonly MappingRow[], input: { feature: string; option: string; item?: { index: number; name: string } }): ChoiceResult {
  const sheet = rec(data);
  const found = findChoice(sheet, rows, input.feature);
  if (!found) return refuse(`The character has no choice ${input.feature}`);
  const { r, all } = found;
  if (!r.choice.imbue) return refuse(`${r.choice.name} puts nothing into items`);
  const picks = sheetPicks(sheet, all);
  const option = optionId(input.option);
  const name = r.choice.options.find((o) => optionId(o.name) === option)?.name ?? input.option;
  const held = imbuedRows(sheet, r.key);
  const now = held.find(({ imbued }) => imbued.option === option);
  const inventory = inventoryOf(sheet);
  const done = (next: Record<string, unknown>): ChoiceResult => ({ ok: true, sheet: next, view: viewOf(next, r, all, picks, rows) });
  if (!input.item) {
    if (!now) return refuse(`${name} is in no item`);
    return done({ ...sheet, inventory: inventory.map((row, i) => (i === now.index ? withoutImbued(row) : row)) });
  }
  const { index } = input.item;
  if (!picks.some((p) => p.feature === r.key && p.option === option)) return refuse(`${name} is not picked for ${r.choice.name}`);
  const spec = optionMapping(r, name, rows)?.mapping.imbue;
  if (!spec) return refuse(`${name} gives an item nothing the app knows: note it on the item by hand`);
  if (inventory[index]?.name !== input.item.name) return refuse(`The inventory changed meanwhile: ${input.item.name} is no longer there`);
  if (now?.index === index) return refuse(`${name} is in ${input.item.name} already`);
  const other = readImbued(inventory[index]);
  if (other && other.feature !== r.key) return refuse(`${input.item.name} holds ${other.name} already`);
  const why = imbueRefusal(withoutImbued(inventory[index]), spec);
  if (why) return refuse(why);
  const active = Math.max(0, Math.floor(formulaValue(r.choice.imbue.active, sheet)));
  if (active < 1) return refuse(`${r.choice.name} puts nothing into items at this level`);

  // The feature's own entry pays, where it counts uses.
  const features = featureList(sheet);
  const own = mappingName(mappingKeyParts(r.key).name);
  const at = features.findIndex((f) => mappingName(entryName(f)) === own && rec(f).uses !== undefined);
  const uses = at < 0 ? null : oneUse(rec(features[at]).uses);
  if (uses === undefined) return refuse(`${entryName(features[at])} has no use left: it comes back with a rest`);

  // It leaves the item it was in, what this item held goes, and past the limit the oldest ends.
  const staying = held.filter((h) => h !== now && h.index !== index);
  const ends = new Set([...(now ? [now.index] : []), index, ...staying.slice(0, Math.max(0, staying.length - active + 1)).map((h) => h.index)]);
  const order = Math.max(0, ...held.map((h) => h.imbued.order)) + 1;
  const freed = inventory.map((row, i) => (ends.has(i) ? withoutImbued(row) : row));
  return done({
    ...sheet, inventory: freed.map((row, i) => (i === index ? withImbued(row, { feature: r.key, option, name, order }, spec) : row)),
    ...(uses && { featuresAndTraits: features.map((f, i) => (i === at ? { ...rec(f), uses } : f)) }),
  });
}

// ── The level-up ──

/** A choice a new level opens: picks it adds (`gained`), picks still open, and whether one known may be replaced. */
export interface LevelUpChoice extends ChoiceView { gained: number; swapOffered: boolean }

/**
 * What a level-up from `before` to `after` opens: each choice whose count grew or that is new, and each that may
 * replace an option at the new level. Their `open` picks are the step's; one skipped stays open on the sheet.
 */
export function levelUpChoices(before: unknown, after: unknown, rows: readonly MappingRow[]): LevelUpChoice[] {
  const was = new Map(sheetChoices(before, rows).map((v) => [v.feature, v]));
  const picks = readChoicePicks(rec(after).choices);
  return sheetChoices(after, rows).flatMap((v) => {
    const prev = was.get(v.feature);
    const gained = v.count - (prev?.count ?? 0);
    const swapOffered = v.swap === 'classLevel' && !!prev && v.classLevel > prev.classLevel && v.picked.length > 0
      && !picks.some((p) => p.feature === v.feature && p.replaced && p.level === v.classLevel);
    return gained > 0 || swapOffered ? [{ ...v, gained: Math.max(0, gained), swapOffered }] : [];
  });
}

/** The sheet as it would be with `className` at `level` (and the total level with it): what the level-up's choice step reads. */
export function withClassLevel(data: unknown, className: string, level: number): Record<string, unknown> {
  const sheet = rec(data);
  const classes = sheetClassLevels(sheet).map((c) => ({ ...c }));
  const stored = Array.isArray(sheet.classes) ? sheet.classes.map((c) => ({ ...rec(c) })) : classes;
  const at = stored.findIndex((c) => lower(c.name) === lower(className));
  if (at >= 0) stored[at] = { ...stored[at], level };
  else stored.push({ name: className.trim(), level });
  const total = stored.reduce((sum, c) => sum + (typeof c.level === 'number' ? c.level : 0), 0);
  return { ...sheet, classes: stored, level: total };
}
