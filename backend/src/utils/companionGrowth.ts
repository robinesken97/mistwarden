// Added for Mistwarden on 2026-12-25.
/**
 * A companion whose numbers grow with its owner: a stat block's `growth` names its Armor Class, hit points, attack bonus, save
 * DC and damage bonus as formulas (rules/effects/model.ts Formula) read on the owner's sheet. A formula replaces the printed
 * number, `{ add }` is added to it and `{ atLeast }` takes the higher of both.
 *
 * `grownStatBlock` writes them into the stat block itself, numbers and text ("+5 to hit", "DC 13", "7 (1d8 + 3)"), so all that
 * reads a stat block (attacks, riders, the DM's card) needs to know nothing of it. Where a number adds or takes the higher one,
 * `growth.printed` keeps what stood there before, so doing it again changes nothing. A number changed by hand since is taken as
 * the printed one. Pure; services/companions.ts finds the owner and stores the result.
 */

import { FORMULA_DEPTH_MAX, formulaValue } from './rules/effects/formula';
import { ANY_CLASS } from './rules/fifthEdition';
import { CLASS_ICONS } from './tokenIcons';
import type { Formula } from './rules/effects/model';
import { readGrowthFormula, type GrowthFormula } from './formulaText';

export const GROWTH_KEYS = ['ac', 'hpMax', 'attack', 'saveDc', 'damage'] as const;
export type GrowthKey = (typeof GROWTH_KEYS)[number];
/** [written, printed] of each number that adds or takes the higher one, in the order the numbers stand. */
type Printed = Partial<Record<GrowthKey, Array<[number, number]>>>;
/** The most pairs kept of one number; the stat block's validator takes as many. */
export const GROWTH_PRINTED_MAX = 500;
/** `attack` is every "+N to hit", `saveDc` every "DC N … saving throw", `damage` the bonus on the first dice of each entry's damage. `owner`: the character it grows with, where the token does not say (services/companions.ts). */
export type CompanionGrowth = Partial<Record<GrowthKey, GrowthFormula>> & { owner?: string; printed?: Printed };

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

const signed = (n: number): string => (n < 0 ? `-${-n}` : `+${n}`);
const LISTS = ['traits', 'actions', 'bonusActions', 'reactions', 'legendaryActions'] as const;
const TO_HIT = /[+\-−–]\s?\d+(?= to hit\b)/g;
const SAVE_DC = /\bDC \d+(?= (?:Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw\b)/gi;
/** "7 (1d8 + 3) slashing damage": the average, the dice, its bonus. */
const DAMAGE = /\b\d+ \((\d{1,3})d(\d{1,3})(\s*[+\-−–]\s*\d+)?\)(?= [a-z]+ damage\b)/i;

/** A number as the text writes it: "+ 4", "−1"; none is 0. */
const numberIn = (text: string | undefined): number => Number((text ?? '0').replace(/[−–]/, '-').replace(/\s/g, ''));
/** What a number that stands in the stat block becomes. */
type Grow = (standing: number) => number;

function grownText(text: string, grow: Partial<Record<GrowthKey, Grow>>): string {
  const { attack, saveDc, damage } = grow;
  let out = text;
  if (attack) out = out.replace(TO_HIT, (toHit) => signed(attack(numberIn(toHit))));
  if (saveDc) out = out.replace(SAVE_DC, (dc) => `DC ${saveDc(Number(dc.slice(3)))}`);
  if (damage) {
    out = out.replace(DAMAGE, (_all, count: string, sides: string, printed: string | undefined) => {
      const bonus = damage(numberIn(printed));
      const average = Math.max(0, Math.floor((Number(count) * (Number(sides) + 1)) / 2) + bonus);
      return `${average} (${count}d${sides}${bonus === 0 ? '' : bonus < 0 ? ` - ${-bonus}` : ` + ${bonus}`})`;
    });
  }
  return out;
}

/** Each named number's Grow on this owner's sheet, and the printed numbers to keep, filled as they are used. */
function growers(growth: CompanionGrowth, owner: unknown) {
  const printed: Printed = { ...growth.printed };
  const grow: Partial<Record<GrowthKey, Grow>> = {};
  for (const key of GROWTH_KEYS) {
    const value = growth[key];
    if (value === undefined) continue;
    const { add, atLeast } = rec(value) as { add?: Formula; atLeast?: Formula };
    const worked = formulaValue(add ?? atLeast ?? value, owner);
    const before = growth.printed?.[key] ?? [];
    const left = [...before];
    const now: Array<[number, number]> = [];
    if (add === undefined && atLeast === undefined) delete printed[key];
    grow[key] = (standing) => {
      let base = standing;
      if (add !== undefined || atLeast !== undefined) {
        // In order, as two printed numbers may have grown into the same one.
        const at = left.findIndex(([written]) => written === standing);
        base = (at >= 0 ? left.splice(at, 1)[0] : before.find(([written]) => written === standing))?.[1] ?? standing;
      }
      const wanted = add !== undefined ? base + worked : atLeast !== undefined ? Math.max(base, worked) : worked;
      const out = Math.min(BOUNDS[key][1], Math.max(BOUNDS[key][0], wanted));
      if (add !== undefined || atLeast !== undefined) {
        now.push([out, base]);
        printed[key] = now.slice(0, GROWTH_PRINTED_MAX);
      }
      return out;
    };
  }
  return { grow, printed };
}

/** The stat block as it stands with this owner's sheet; the same object where nothing changes. */
export function grownStatBlock<T>(statBlock: T, owner: unknown): T {
  const growth = growthOf(statBlock);
  if (!growth) return statBlock;
  const { grow, printed } = growers(growth, owner);
  const block = rec(statBlock);
  const next: Record<string, unknown> = { ...block };
  for (const key of ['ac', 'hpMax'] as const) {
    const to = grow[key];
    // A number the stat block has none of can only be replaced, or be the lower one.
    if (to) next[key] = to(typeof block[key] === 'number' ? (block[key] as number) : 0);
  }
  for (const list of LISTS) {
    if (!Array.isArray(block[list])) continue;
    next[list] = (block[list] as unknown[]).map((entry) => {
      const { description } = rec(entry);
      return typeof description === 'string' ? { ...rec(entry), description: grownText(description, grow) } : entry;
    });
  }
  if (Object.keys(printed).length) next.growth = { ...growth, printed };
  return JSON.stringify(next) === JSON.stringify(block) ? statBlock : (next as T);
}

/** A token's hit points with a new maximum: what it lost stays lost, and one at 0 stays there. */
export function grownHitPoints<T extends { current: number; max: number }>(hp: T, max: number): T {
  if (hp.max === max) return hp;
  return { ...hp, max, current: hp.current <= 0 ? hp.current : Math.max(1, Math.min(max, hp.current + max - hp.max)) };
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
