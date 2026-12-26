// Added for Mistwarden on 2026-12-16. Duplicated directory: see model.ts.
/**
 * Which part of a damage roll is of which type. The client sends the parts
 * attackDamage worked out (`damageParts` of `dice.roll`), withDamageParts
 * keeps them in the roll's breakdown beside its dice, and damageByType reads
 * a stored roll back as the typed amounts hitAfterDefenses takes. Pure, on
 * both sides. Nothing here guesses: parts that do not fit the dice exactly
 * give null, and the roll shows its total alone.
 */

import { DAMAGE_TYPES, type DamageType } from './model';
import type { HitPart } from './res';

/** One typed part of a damage roll, in the order of the expression; `type` null where it is not known. */
export interface DamageRollPart { expression: string; type: DamageType | null }

export const MAX_PARTS = 8;
/** The dice parser's limit for a whole expression. */
const MAX_LENGTH = 200;

const TERM = String.raw`(?:\d*d\d+(?:(?:kh|kl|dl)\d+)?|\d+)`;
const TERMS = new RegExp(`^[+-]?${TERM}(?:[+-]${TERM})*$`);
const EACH_TERM = new RegExp(`([+-]?)(${TERM})`, 'g');

/** An expression as the dice parser sees it: in lower case, without the spaces around its operators. */
const asParsed = (expression: string) => expression.toLowerCase().replace(/\u2212/g, '-').trim().replace(/\s*([-+*/])\s*/g, '$1');

/** The terms of an expression or of a roll's formula ("7 + 4 - 1"), each with its sign; null where it holds more than terms added and taken off. */
export function signedTerms(text: string): Array<{ sign: 1 | -1; term: string }> | null {
  const parsed = asParsed(text);
  if (!TERMS.test(parsed)) return null;
  return [...parsed.matchAll(EACH_TERM)].map(([, sign, term]) => ({ sign: sign === '-' ? -1 : 1, term }));
}

/** The parts where they are sound for `expression` (at most 8, known types, joined with "+" the expression itself), else null. */
export function soundDamageParts(raw: unknown, expression: string): DamageRollPart[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_PARTS) return null;
  const parts: DamageRollPart[] = [];
  for (const part of raw as Array<Partial<DamageRollPart> | null>) {
    if (typeof part?.expression !== 'string' || part.expression.length > MAX_LENGTH) return null;
    if (part.type !== null && !(DAMAGE_TYPES as readonly unknown[]).includes(part.type)) return null;
    parts.push({ expression: part.expression, type: part.type as DamageType | null });
  }
  if (parts.map((p) => asParsed(p.expression)).join('+') !== asParsed(expression)) return null;
  return signedTerms(expression) && parts.every((p) => signedTerms(p.expression)) ? parts : null;
}

/** The damage type of each group of dice of an expression, in their order, by its sound parts; empty where they say none. */
export const typesOfDice = (raw: unknown, expression: string): Array<DamageType | null> =>
  (soundDamageParts(raw, expression) ?? []).flatMap((p) => (p.expression.match(/\d*d\d+/gi) ?? []).map(() => p.type));

/** A roll's breakdown with its damage parts, where they are sound for what was rolled; as it is otherwise. */
export function withDamageParts<B extends { expression: string }>(breakdown: B, raw: unknown): B & { parts?: DamageRollPart[] } {
  const parts = soundDamageParts(raw, breakdown.expression);
  return parts ? { ...breakdown, parts } : breakdown;
}

/** A stored or live roll as damageByType reads it. The breakdown is a JSON column, so nothing in it is taken for granted. */
export interface TypedRoll {
  result: number;
  kind?: string | null;
  purpose?: string | null;
  breakdown?: {
    expression?: string;
    formula?: string;
    parts?: unknown;
    rolls?: ReadonlyArray<{ type: string; notation?: string; total?: number; value?: number }>;
  } | null;
}

/**
 * The damage of a roll by type, each type once, in the order rolled (`type`
 * null for a part of no known type); null where only the total is known.
 * Every group of dice and every number must be the next term of exactly one
 * part, and the amounts must add up to the result.
 */
export function damageByType(roll: TypedRoll): HitPart[] | null {
  const { breakdown, result, kind } = roll;
  if (kind && kind !== 'damage') return null;
  if (breakdown?.parts == null) return typeOfOldRoll(roll);
  const { rolls, formula, expression } = breakdown;
  if (!Array.isArray(rolls) || typeof formula !== 'string' || typeof expression !== 'string') return null;
  const parts = soundDamageParts(breakdown.parts, expression);
  // A group keeps its number alone; what was done with it stands only in the formula.
  const signed = signedTerms(formula);
  if (!parts || signed?.length !== rolls.length) return null;

  const byType = new Map<DamageType | null, number>();
  let at = 0;
  for (const part of parts) {
    for (const { sign, term } of signedTerms(part.expression)!) {
      const group = rolls[at];
      const inFormula = signed[at];
      at += 1;
      if (!group || !inFormula) return null;
      const dice = group.type === 'dice';
      const amount = dice ? group.total : group.value;
      if (dice ? group.notation?.toLowerCase() !== term : amount !== Number(term)) return null;
      if (amount !== Number(inFormula.term) || sign !== inFormula.sign) return null;
      byType.set(part.type, (byType.get(part.type) ?? 0) + inFormula.sign * amount);
    }
  }
  const out = [...byType].map(([type, amount]) => ({ type, amount }));
  // A type below 0 (1d4-3) would make an immunity to it raise the hit.
  if (out.some((p) => p.amount < 0)) return null;
  return at === rolls.length && out.reduce((sum, p) => sum + p.amount, 0) === result ? out : null;
}

/**
 * A roll without parts (from before them, or one the server names a type in:
 * a zone, a fall): all of it is the one type its purpose names ("Longsword
 * Damage (slashing)"). Null where it names several, or a rider's or
 * feature's term ("Divine Favor +1d4"), or anything was added after.
 */
function typeOfOldRoll({ result, purpose }: TypedRoll): HitPart[] | null {
  const line = /\bdamage\s*\(([^()]*)\)$/i.exec((purpose ?? '').trim())?.[1];
  if (!line) return null;
  const words = line.split(',').map((word) => word.trim().toLowerCase());
  if (words.some((word) => /\s[+-]\d/.test(word))) return null;
  const types = DAMAGE_TYPES.filter((type) => words.includes(type));
  return types.length === 1 ? [{ type: types[0], amount: result }] : null;
}
