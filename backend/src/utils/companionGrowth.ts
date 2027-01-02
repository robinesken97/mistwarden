// Added for Mistwarden on 2026-12-25.
/**
 * A companion whose numbers grow with its owner: a stat block's `growth` names its Armor Class, hit points, attack bonus, save
 * DC and damage bonus as formulas (rules/effects/model.ts Formula) read on the owner's sheet. A formula replaces the printed
 * number, `{ add }` is added to it and `{ atLeast }` takes the higher of both.
 *
 * `grownStatBlock` writes them into the stat block itself, numbers and text ("+5 to hit", "DC 13", "7 (1d8 + 3)"), so all that
 * reads a stat block (attacks, riders, the DM's card) needs to know nothing of it. Where a number adds or takes the higher one,
 * the printed number or text is kept beside the grown one (companionPrinted.ts), and growing always starts from it: doing it
 * again changes nothing. What its summoner's features give the creature (rules/effects/summonBuff.ts) comes on top, the same way, and
 * is named in `growth.boons`. Pure; services/companions.ts finds the owner and stores the result.
 */

import { isDeepStrictEqual } from 'util';
import { GROWN_FIELDS, GROWN_LISTS, printedStatBlock, withTextNumbers } from './companionPrinted';
import { FORMULA_DEPTH_MAX, formulaValue } from './rules/effects/formula';
import { ABILITY_KEYS, ANY_CLASS, abilityModifier } from './rules/fifthEdition';
import { boonsOn, type CreatureBoon } from './rules/effects/summonBuff';
import { CLASS_ICONS } from './tokenIcons';
import type { Formula } from './rules/effects/model';
import { readGrowthFormula, type GrowthFormula } from './formulaText';

export const GROWTH_KEYS = ['ac', 'hpMax', 'attack', 'saveDc', 'damage', 'saves'] as const;
export type GrowthKey = (typeof GROWTH_KEYS)[number];
/** The most [written, printed] pairs a block stored before 2026-12-26 holds of one number (companionPrinted.ts). */
export const GROWTH_PRINTED_MAX = 500;
/** `attack` is every "+N to hit", `saveDc` every "DC N … saving throw", `damage` the bonus of each hit's own damage, `saves` the saving throws the block lists, all six where it lists none. `owner`: the character it grows with, where the token does not say (services/companions.ts). `printed`: companionPrinted.ts. */
export type CompanionGrowth = Partial<Record<GrowthKey, GrowthFormula>> & { owner?: string; printed?: unknown; boons?: CreatureBoon[]; bond?: CompanionBond };
/** What binds it to its owner besides (services/companionTurn.ts): it acts right after the owner, acts only for the owner's bonus action, and is whole again after a long rest. */
export interface CompanionBond { turn?: 'owner'; command?: 'bonus'; returns?: 'long' }
/** A stat block's bond, or null. */
export const bondOf = (statBlock: unknown): CompanionBond | null => {
  const { bond } = rec(rec(statBlock).growth);
  return bond && typeof bond === 'object' ? (bond as CompanionBond) : null;
};

/** The bounds of each number, as the stat block's own are (validators/statBlock.ts). */
const BOUNDS: Record<GrowthKey, [number, number]> = { ac: [0, 99], hpMax: [1, 99_999], attack: [-20, 60], saveDc: [1, 40], damage: [-20, 99], saves: [-20, 50] };

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** A stat block's growth, or null for a creature that has none. */
export function growthOf(statBlock: unknown): CompanionGrowth | null {
  const growth = rec(rec(statBlock).growth);
  return GROWTH_KEYS.some((key) => growth[key] !== undefined) ? (growth as CompanionGrowth) : null;
}

/** The stat block without the character its growth names: an id of another campaign says nothing here. */
export function withoutGrowthOwner<T>(statBlock: T): T {
  const { growth } = rec(statBlock);
  if (rec(growth).owner === undefined) return statBlock;
  const { owner: _elsewhere, ...rest } = rec(growth);
  return { ...statBlock, growth: rest };
}

/** What a printed number becomes on this owner's sheet, for each number the growth names. */
function growers(growth: CompanionGrowth, owner: unknown): Partial<Record<GrowthKey, (printed: number) => number>> {
  return Object.fromEntries(GROWTH_KEYS.filter((key) => growth[key] !== undefined).map((key) => {
    const { add, atLeast } = rec(growth[key]) as { add?: Formula; atLeast?: Formula };
    const worked = formulaValue(add ?? atLeast ?? growth[key], owner);
    const [min, max] = BOUNDS[key];
    return [key, (printed: number) => Math.min(Math.max(max, printed), Math.max(min, add !== undefined ? printed + worked : atLeast !== undefined ? Math.max(printed, worked) : worked))];
  }));
}

/** The saving throws with what grows and what was given (`more`): a listed one's number, else the ability's modifier. Undefined where none changes. */
function grownSaves(block: Record<string, unknown>, grow: ((printed: number) => number) | undefined, more: number): Record<string, number> | undefined {
  const listed = rec(block.savingThrows);
  const next: Record<string, unknown> = { ...listed };
  const none = !ABILITY_KEYS.some((key) => typeof listed[key] === 'number');
  for (const key of ABILITY_KEYS) {
    const score = rec(block.abilities)[key];
    const from = typeof listed[key] === 'number' ? (listed[key] as number) : typeof score === 'number' ? abilityModifier(score) : null;
    if (from === null) continue;
    const to = Math.min(50, Math.max(-50, (grow && (none || listed[key] !== undefined) ? grow(from) : from) + more));
    if (to !== from) next[key] = to;
  }
  return isDeepStrictEqual(next, listed) ? undefined : (next as Record<string, number>);
}

const sumOf = (boons: readonly CreatureBoon[], key: 'hp' | 'toHit' | 'damage' | 'saves'): number => boons.reduce((sum, b) => sum + (b[key] ?? 0), 0);

/** What a text's attacks get: a bonus to damage is theirs alone, never a breath's or a trait's. */
const givenToHits = (text: string, toHit: number, damage: number) => ({
  ...(toHit !== 0 && { attack: (n: number) => n + toHit }), ...(damage !== 0 && / to hit\b/.test(text) && /\bHit:/i.test(text) && { damage: (n: number) => n + damage }),
});

/** The stat block as it stands with this owner's sheet and what its summoner gives it; the same object where nothing changes. */
export function grownStatBlock<T>(statBlock: T, owner: unknown, boons: readonly CreatureBoon[] = []): T {
  const growth = growthOf(statBlock) ?? {};
  if (!growthOf(statBlock) && boons.length === 0) return boonsOn(statBlock).length > 0 ? printedStatBlock(statBlock) : statBlock;
  const grow = growers(growth, owner);
  const given = { hpMax: sumOf(boons, 'hp'), toHit: sumOf(boons, 'toHit'), damage: sumOf(boons, 'damage') };
  const block = rec(printedStatBlock(statBlock));
  const next: Record<string, unknown> = { ...block };
  const printed: Record<string, unknown> = {};
  for (const key of GROWN_FIELDS) {
    const to = grow[key];
    const from = typeof block[key] === 'number' ? (block[key] as number) : null;
    // A number the stat block does not have (a sentence among its traits) has nothing to add to.
    const more = key === 'hpMax' ? given.hpMax : 0;
    const grown = to && (from !== null || rec(growth[key]).add === undefined) ? to(from ?? 0) : from;
    if (grown === null) continue;
    next[key] = more === 0 ? grown : Math.min(BOUNDS[key][1], Math.max(BOUNDS[key][0], grown + more));
    if (next[key] !== from) printed[key] = from;
  }
  for (const list of GROWN_LISTS) {
    if (!Array.isArray(block[list])) continue;
    next[list] = (block[list] as unknown[]).map((entry) => {
      const { description } = rec(entry);
      if (typeof description !== 'string') return entry;
      const own = withTextNumbers(description, grow);
      const grown = boons.length === 0 ? own : withTextNumbers(own, givenToHits(own, given.toHit, given.damage));
      return grown === description ? entry : { ...rec(entry), description: grown, printed: description };
    });
  }
  const saves = grownSaves(block, grow.saves, sumOf(boons, 'saves'));
  if (saves) {
    next.savingThrows = saves;
    printed.savingThrows = block.savingThrows ?? null;
  }
  if (Object.keys(printed).length || boons.length) next.growth = { ...rec(block.growth), ...(Object.keys(printed).length > 0 && { printed }), ...(boons.length > 0 && { boons: [...boons] }) };
  // Not by the text of it: the database orders keys its own way.
  return isDeepStrictEqual(next, statBlock) ? statBlock : (next as T);
}

/**
 * A token's hit points with a new maximum: what it lost stays lost, and one at 0 stays there. A loss that no longer fits under a
 * lower maximum is kept in `owed`, so that raising the maximum again heals nobody; damage and healing done since (`at` less the
 * hit points now) count against it.
 * shortcut: what a hit takes past 0 is not counted, so one brought to 0 and healed at the lower maximum owes a little less.
 */
export function grownHitPoints<T extends { current: number; max: number; owed?: { at: number; lost: number } }>(hp: T, max: number): T {
  if (hp.max === max) return hp;
  const { owed, ...rest } = hp;
  const lost = Math.max(hp.max - hp.current, owed ? owed.lost + owed.at - hp.current : 0);
  const current = hp.current <= 0 ? hp.current : Math.max(1, Math.min(max, max - lost));
  return { ...rest, max, current, ...(lost > max - current && { owed: { at: current, lost } }) } as T;
}

type HitPointsKept = { current: number; max: number; temp?: number; owed?: { at: number; lost: number } };
/** A token's hit points as its stat block goes from `before` to `after`: the numbers grown follow, a maximum typed by hand is never lowered, and what its summoner gives is counted apart. */
export function hitPointsAfter<T extends HitPointsKept>(hp: T, before: unknown, after: unknown): T {
  const [had, has] = [sumOf(boonsOn(before), 'hp'), sumOf(boonsOn(after), 'hp')];
  const maxOf = (block: unknown, given: number) => { const { hpMax } = rec(block); return typeof hpMax === 'number' ? hpMax - given : null; };
  const [was, is] = [maxOf(before, had), maxOf(after, has)];
  const own = hp.max - had;
  const next = is === null || is === was ? own : was === null || own === was ? is : Math.max(own, is);
  return grownHitPoints(hp, Math.max(1, next + has));
}

/** The hit points of a creature whose stat block no longer says what it was given (the GM wrote another, or took it off): less that much. */
export function hitPointsWithout<T extends HitPointsKept>(hp: T, before: unknown): T {
  const given = sumOf(boonsOn(before), 'hp');
  return given === 0 ? hp : grownHitPoints(hp, Math.max(1, hp.max - given));
}

/** The stat block without what its summoner's features gave it, what grew with an owner kept: there is no owner's sheet to work it out again, so what was given is taken off. */
function withoutGiven<T>(statBlock: T): T {
  const boons = boonsOn(statBlock);
  if (boons.length === 0 || !growthOf(statBlock)) return boons.length === 0 ? statBlock : printedStatBlock(statBlock);
  const [block, was] = [rec(statBlock), rec(printedStatBlock(statBlock))];
  const [hp, toHit, damage, more] = [sumOf(boons, 'hp'), sumOf(boons, 'toHit'), sumOf(boons, 'damage'), sumOf(boons, 'saves')];
  const next: Record<string, unknown> = { ...block };
  const printed: Record<string, unknown> = {};
  if (typeof block.hpMax === 'number' && hp !== 0) next.hpMax = Math.max(1, block.hpMax - hp);
  for (const key of GROWN_FIELDS) if (next[key] !== was[key]) printed[key] = was[key] ?? null;
  if (more !== 0) {
    // A save the stat block did not list, back at its ability's modifier, is not listed again.
    const listed = rec(was.savingThrows);
    const own = Object.entries(rec(block.savingThrows)).flatMap(([key, n]) => {
      const score = rec(block.abilities)[key];
      const less = (n as number) - more;
      return listed[key] === undefined && typeof score === 'number' && less === abilityModifier(score) ? [] : [[key, less] as const];
    });
    if (own.length > 0 || was.savingThrows !== undefined) next.savingThrows = Object.fromEntries(own);
    else delete next.savingThrows;
  }
  if (!isDeepStrictEqual(next.savingThrows, was.savingThrows)) printed.savingThrows = was.savingThrows ?? null;
  for (const list of GROWN_LISTS) {
    if (!Array.isArray(block[list])) continue;
    next[list] = (block[list] as unknown[]).map((entry, i) => {
      const { description } = rec(entry);
      if (typeof description !== 'string') return entry;
      const before = rec((was[list] as unknown[])[i]);
      const own = withTextNumbers(description, givenToHits(description, -toHit, -damage));
      return own === before.description ? before : { ...rec(entry), description: own, printed: before.description };
    });
  }
  next.growth = { ...rec(was.growth), ...(Object.keys(printed).length > 0 && { printed }) };
  return next as T;
}

/** A creature without what its summoner gave it: a copy, or one in another campaign. What grew with an owner stays. */
export function withoutBoons<T extends { statBlock?: unknown; hp?: HitPointsKept | null; boons?: unknown }>({ boons: _set, ...token }: T): Omit<T, 'boons'> {
  if (boonsOn(token.statBlock).length === 0) return token;
  const given = sumOf(boonsOn(token.statBlock), 'hp');
  return { ...token, statBlock: withoutGiven(token.statBlock), ...(token.hp && { hp: grownHitPoints(token.hp, Math.max(1, token.hp.max - given)) }) };
}

/** The twelve classes of the rules; a library may name more. */
const RULES_CLASSES: readonly string[] = CLASS_ICONS;

/** The formulas of a growth that name a class which neither the rules nor the library (`library`, its class names) have. */
export function unknownGrowthClasses(statBlock: unknown, library: readonly string[]): Array<[GrowthKey, string]> {
  const known = new Set([...RULES_CLASSES, ANY_CLASS, ...library.map((name) => name.trim().toLowerCase())]);
  const named = (formula: unknown, depth = 0): string[] => {
    const f = rec(formula);
    if (typeof f.class === 'string') return known.has(f.class.trim().toLowerCase()) ? [] : [f.class];
    const inner = Array.isArray(f.sum) ? f.sum : [f.add, f.atLeast].filter((v) => v !== undefined);
    return depth > FORMULA_DEPTH_MAX ? [] : inner.flatMap((part) => named(part, depth + 1));
  };
  const growth = growthOf(statBlock);
  return growth ? GROWTH_KEYS.flatMap((key) => named(growth[key]).map((name): [GrowthKey, string] => [key, name])) : [];
}

export const noClassSentence = (name: string): string => `There is no class called ${name}.`;
/** The same for an import, which keeps the formula: the class may come with a later file. */
export const noClassYetSentence = (name: string): string => `There is no class called ${name} in the library yet. The number counts 0 until there is.`;

// ── In a book's Markdown ──

/** The trait a stat block says it with: `***Grows with Its Owner.*** Armor Class 11 + PB; hit points 5 + 5 x level; …`. */
export const GROWTH_TRAIT = /^grows with (?:its|their|the|your) owner$/i;
const LABELS: Array<[RegExp, GrowthKey]> = [
  [/^(?:armor class|ac)\b:?\s*/i, 'ac'], [/^(?:hit points?(?: maximum)?|hp)\b:?\s*/i, 'hpMax'], [/^(?:attack(?: bonus| rolls?)?|to hit)\b:?\s*/i, 'attack'],
  [/^(?:save|saving throw) dc\b:?\s*/i, 'saveDc'], [/^sav(?:es|ing throws?)\b:?\s*/i, 'saves'], [/^damage(?: bonus)?\b:?\s*/i, 'damage'],
];

/** The growth such a trait's text names, and what of it does not read. The trait stays in the stat block either way. */
export function readGrowthText(text: string): { growth: CompanionGrowth | null; warnings: string[] } {
  const growth: CompanionGrowth = {};
  const warnings: string[] = [];
  for (const part of text.replace(/\s+/g, ' ').split(/[;\n]/).map((p) => p.trim().replace(/\.$/, '')).filter(Boolean)) {
    const [label, key] = LABELS.find(([pattern]) => pattern.test(part)) ?? [];
    const formula = label && readGrowthFormula(part.replace(label, ''));
    if (key && formula !== null && formula !== undefined && growth[key] === undefined) growth[key] = formula;
    else warnings.push(`"${part.slice(0, 80)}" is no number that grows: kept as text`);
  }
  return { growth: GROWTH_KEYS.some((key) => growth[key] !== undefined) ? growth : null, warnings };
}
