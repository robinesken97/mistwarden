// Added for Mistwarden on 2026-12-12. Duplicated directory: see model.ts.
/** What a Formula (model.ts) gives on a sheet, and the words for its parts. */

import {
  ABILITY_KEYS,
  ABILITY_LABELS,
  FIFTH_EDITION_ABILITY_NAMES,
  levelFormulaValue,
  readLevelFormula,
  sheetAbilityModifier,
  sheetProficiencyBonus,
  totalLevel,
  type AbilityKey,
  type BreakdownTerm,
} from '../fifthEdition';
import type { Formula } from './model';

/** The deepest sums may nest; deeper parts read as 0, and the server refuses them. */
export const FORMULA_DEPTH_MAX = 4;
const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});
const whole = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isInteger(value) ? value : fallback);

export const isAbilityKey = (value: unknown): value is AbilityKey => (ABILITY_KEYS as readonly unknown[]).includes(value);

/** The sheet's modifier for an ability key ("con"). */
export const abilityKeyModifier = (data: unknown, key: AbilityKey): number => sheetAbilityModifier(data, FIFTH_EDITION_ABILITY_NAMES[ABILITY_KEYS.indexOf(key)]);

export { totalLevel as sheetTotalLevel };

/** The largest value a formula gives either way; the server refuses a typed number past the same bounds. */
export const FORMULA_VALUE_MAX = 999;
const clamp = (n: number): number => Math.max(-FORMULA_VALUE_MAX, Math.min(FORMULA_VALUE_MAX, n));

/**
 * What a formula gives on this sheet. A walk over the JSON shapes of Formula,
 * never evaluated as code. Anything unreadable gives 0; every value is held
 * to ±FORMULA_VALUE_MAX, a sum reads at most four parts and FORMULA_DEPTH_MAX
 * levels, so a hand-edited or hostile formula cannot grow a number without bound.
 */
export function formulaValue(formula: unknown, data: unknown, depth = 0): number {
  if (typeof formula === 'number') return Number.isFinite(formula) ? clamp(formula) : 0;
  const f = rec(formula);
  if (isAbilityKey(f.ability)) {
    const mod = abilityKeyModifier(data, f.ability);
    return clamp(typeof f.min === 'number' && Number.isFinite(f.min) ? Math.max(f.min, mod) : mod);
  }
  if (Array.isArray(f.best)) return Math.max(...f.best.filter(isAbilityKey).map((key) => abilityKeyModifier(data, key)), ...(f.best.some(isAbilityKey) ? [] : [0]));
  if (f.proficiency === true) return clamp(sheetProficiencyBonus(data) * whole(f.times, 1));
  if (f.totalLevel === true) {
    const level = totalLevel(data);
    return clamp((f.divideUp ? Math.ceil(level / Math.max(1, whole(f.divideUp, 1))) : level) * whole(f.times, 1));
  }
  if (Array.isArray(f.sum)) return depth >= FORMULA_DEPTH_MAX ? 0 : clamp(f.sum.slice(0, 4).reduce((total: number, part) => total + formulaValue(part, data, depth + 1), 0));
  const level = readLevelFormula(formula);
  return level ? clamp(levelFormulaValue(level, data)) : 0;
}

/** A formula as stored, or undefined for one no reader knows: its parts are what formulaValue reads, a level formula by its own reader. */
export function readFormula(raw: unknown, depth = 0): Formula | undefined {
  if (typeof raw === 'number') return Number.isInteger(raw) && Math.abs(raw) <= FORMULA_VALUE_MAX ? raw : undefined;
  const f = rec(raw);
  if (isAbilityKey(f.ability)) return { ability: f.ability, ...(Number.isInteger(f.min) && { min: f.min as number }) };
  if (Array.isArray(f.best)) return f.best.length > 1 && f.best.every(isAbilityKey) ? { best: f.best } : undefined;
  if (f.proficiency === true) return { proficiency: true, ...(Number.isInteger(f.times) && { times: f.times as number }) };
  if (f.totalLevel === true) return { totalLevel: true, ...(Number.isInteger(f.times) && { times: f.times as number }), ...(Number.isInteger(f.divideUp) && { divideUp: f.divideUp as number }) };
  if (!Array.isArray(f.sum)) return readLevelFormula(raw) ?? undefined;
  const parts = depth < FORMULA_DEPTH_MAX && f.sum.length >= 2 && f.sum.length <= 4 ? f.sum.map((part) => readFormula(part, depth + 1)) : [];
  return parts.length > 0 && parts.every((p) => p !== undefined) ? { sum: parts } : undefined;
}

/** Whether a formula reads an ability modifier anywhere. */
export function formulaReadsAbility(formula: unknown, depth = 0): boolean {
  const f = rec(formula);
  if (isAbilityKey(f.ability) || Array.isArray(f.best)) return true;
  return Array.isArray(f.sum) && depth < FORMULA_DEPTH_MAX && f.sum.some((part) => formulaReadsAbility(part, depth + 1));
}

/**
 * A formula as breakdown terms, each named after the source: in a sum, a
 * typed number is the "Base" and an ability reads "Unarmored Defense
 * (Constitution)"; anything else, a lone number included, takes the source's
 * name. Unarmored Defense, 10 + CON: Base 10, Unarmored Defense (Constitution).
 */
export function formulaTerms(formula: Formula, data: unknown, label: string): BreakdownTerm[] {
  const f = rec(formula);
  if (!Array.isArray(f.sum)) return [{ label: isAbilityKey(f.ability) ? `${label} (${ABILITY_LABELS[f.ability]})` : label, amount: formulaValue(formula, data) }];
  return (f.sum as Formula[]).map((part) => ({
    label: typeof part === 'number' ? 'Base' : isAbilityKey(rec(part).ability) ? `${label} (${ABILITY_LABELS[rec(part).ability as AbilityKey]})` : label,
    amount: formulaValue(part, data, 1),
  }));
}
