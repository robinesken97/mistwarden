// Added for Mistwarden on 2026-12-25.
/**
 * A companion whose numbers grow with its owner: a stat block's `growth` names its Armor Class, hit points, attack bonus, save
 * DC and damage bonus as formulas (rules/effects/model.ts Formula) read on the owner's sheet. A formula replaces the printed
 * number, `{ add }` is added to it and `{ atLeast }` takes the higher of both.
 *
 * `grownStatBlock` writes them into the stat block itself, numbers and text ("+5 to hit", "DC 13", "7 (1d8 + 3)"), so all that
 * reads a stat block (attacks, riders, the DM's card) needs to know nothing of it. Where a number adds or takes the higher one,
 * the printed number or text is kept beside the grown one (companionPrinted.ts), and growing always starts from it: doing it
 * again changes nothing. Pure; services/companions.ts finds the owner and stores the result.
 */

import { isDeepStrictEqual } from 'util';
import { GROWN_FIELDS, GROWN_LISTS, printedStatBlock, withTextNumbers } from './companionPrinted';
import { FORMULA_DEPTH_MAX, formulaValue } from './rules/effects/formula';
import { ANY_CLASS } from './rules/fifthEdition';
import { CLASS_ICONS } from './tokenIcons';
import type { Formula } from './rules/effects/model';
import { readGrowthFormula, type GrowthFormula } from './formulaText';

export const GROWTH_KEYS = ['ac', 'hpMax', 'attack', 'saveDc', 'damage'] as const;
export type GrowthKey = (typeof GROWTH_KEYS)[number];
/** The most [written, printed] pairs a block stored before 2026-12-26 holds of one number (companionPrinted.ts). */
export const GROWTH_PRINTED_MAX = 500;
/** `attack` is every "+N to hit", `saveDc` every "DC N … saving throw", `damage` the bonus of each hit's own damage. `owner`: the character it grows with, where the token does not say (services/companions.ts). `printed`: companionPrinted.ts. */
export type CompanionGrowth = Partial<Record<GrowthKey, GrowthFormula>> & { owner?: string; printed?: unknown };

/** The bounds of each number, as the stat block's own are (validators/statBlock.ts). */
const BOUNDS: Record<GrowthKey, [number, number]> = { ac: [0, 99], hpMax: [1, 99_999], attack: [-20, 60], saveDc: [1, 40], damage: [-20, 99] };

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

/** The stat block as it stands with this owner's sheet; the same object where nothing changes. */
export function grownStatBlock<T>(statBlock: T, owner: unknown): T {
  const growth = growthOf(statBlock);
  if (!growth) return statBlock;
  const grow = growers(growth, owner);
  const block = rec(printedStatBlock(statBlock));
  const next: Record<string, unknown> = { ...block };
  const printed: Record<string, number | null> = {};
  for (const key of GROWN_FIELDS) {
    const to = grow[key];
    const from = typeof block[key] === 'number' ? (block[key] as number) : null;
    // A number the stat block does not have (a sentence among its traits) has nothing to add to.
    if (!to || (from === null && rec(growth[key]).add !== undefined)) continue;
    next[key] = to(from ?? 0);
    if (next[key] !== from) printed[key] = from;
  }
  for (const list of GROWN_LISTS) {
    if (!Array.isArray(block[list])) continue;
    next[list] = (block[list] as unknown[]).map((entry) => {
      const { description } = rec(entry);
      if (typeof description !== 'string') return entry;
      const grown = withTextNumbers(description, grow);
      return grown === description ? entry : { ...rec(entry), description: grown, printed: description };
    });
  }
  if (Object.keys(printed).length) next.growth = { ...rec(block.growth), printed };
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
  if (hp.current <= 0) return { ...rest, max } as T;
  const lost = Math.max(hp.max - hp.current, owed ? owed.lost + owed.at - hp.current : 0);
  const current = Math.max(1, Math.min(max, max - lost));
  return { ...rest, max, current, ...(lost > max - current && { owed: { at: current, lost } }) } as T;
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
  [/^(?:save|saving throw) dc\b:?\s*/i, 'saveDc'], [/^damage(?: bonus)?\b:?\s*/i, 'damage'],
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
