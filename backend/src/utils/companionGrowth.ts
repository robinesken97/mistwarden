// Added for Mistwarden on 2026-12-25.
/**
 * A companion whose numbers grow with its owner: a stat block's `growth` names its Armor Class, hit points, attack bonus, save
 * DC and damage bonus as formulas (rules/effects/model.ts Formula) read on the owner's sheet.
 *
 * `grownStatBlock` writes them into the stat block itself, numbers and text ("+5 to hit", "DC 13", "7 (1d8 + 3)"), so all that
 * reads a stat block (attacks, riders, the DM's card) needs to know nothing of it. Every formula gives the whole number, never
 * an amount on top, so doing it again changes nothing. Pure; services/companions.ts finds the owner and stores the result.
 */

import { formulaValue } from './rules/effects/formula';
import type { Formula } from './rules/effects/model';
import { readFormulaText } from './formulaText';

export const GROWTH_KEYS = ['ac', 'hpMax', 'attack', 'saveDc', 'damage'] as const;
export type GrowthKey = (typeof GROWTH_KEYS)[number];
/** `attack` is every "+N to hit", `saveDc` every "DC N … saving throw", `damage` the bonus on the first dice of each entry's damage. `owner`: the character it grows with, where the token does not say (services/companions.ts). */
export type CompanionGrowth = Partial<Record<GrowthKey, Formula>> & { owner?: string };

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
const DAMAGE = /\b\d+ \((\d{1,3})d(\d{1,3})(?:\s*[+\-−–]\s*\d+)?\)(?= [a-z]+ damage\b)/i;

function grownText(text: string, numbers: Partial<Record<GrowthKey, number>>): string {
  let out = text;
  if (numbers.attack !== undefined) out = out.replace(TO_HIT, signed(numbers.attack));
  if (numbers.saveDc !== undefined) out = out.replace(SAVE_DC, `DC ${numbers.saveDc}`);
  const { damage } = numbers;
  if (damage !== undefined) {
    out = out.replace(DAMAGE, (_all, count: string, sides: string) => {
      const average = Math.max(0, Math.floor((Number(count) * (Number(sides) + 1)) / 2) + damage);
      return `${average} (${count}d${sides}${damage === 0 ? '' : damage < 0 ? ` - ${-damage}` : ` + ${damage}`})`;
    });
  }
  return out;
}

/** The stat block as it stands with this owner's sheet; the same object where nothing changes. */
export function grownStatBlock<T>(statBlock: T, owner: unknown): T {
  const growth = growthOf(statBlock);
  if (!growth) return statBlock;
  const numbers = Object.fromEntries(GROWTH_KEYS.flatMap((key) => (growth[key] === undefined ? [] : [[key, Math.min(BOUNDS[key][1], Math.max(BOUNDS[key][0], formulaValue(growth[key], owner)))]]))) as Partial<Record<GrowthKey, number>>;
  const block = rec(statBlock);
  const next: Record<string, unknown> = { ...block, ...(numbers.ac !== undefined && { ac: numbers.ac }), ...(numbers.hpMax !== undefined && { hpMax: numbers.hpMax }) };
  for (const list of LISTS) {
    if (!Array.isArray(block[list])) continue;
    next[list] = (block[list] as unknown[]).map((entry) => {
      const { description } = rec(entry);
      return typeof description === 'string' ? { ...rec(entry), description: grownText(description, numbers) } : entry;
    });
  }
  return JSON.stringify(next) === JSON.stringify(block) ? statBlock : (next as T);
}

/** A token's hit points with a new maximum: what it lost stays lost, and one at 0 stays there. */
export function grownHitPoints<T extends { current: number; max: number }>(hp: T, max: number): T {
  if (hp.max === max) return hp;
  return { ...hp, max, current: hp.current <= 0 ? hp.current : Math.max(1, Math.min(max, hp.current + max - hp.max)) };
}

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
    const formula = label && readFormulaText(part.replace(label, ''));
    if (key && formula !== null && formula !== undefined && growth[key] === undefined) growth[key] = formula;
    else warnings.push(`"${part.slice(0, 80)}" is no number that grows: kept as text`);
  }
  return { growth: GROWTH_KEYS.some((key) => growth[key] !== undefined) ? growth : null, warnings };
}
