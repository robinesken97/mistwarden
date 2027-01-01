// Added for Mistwarden on 2026-12-26. Duplicated directory: see model.ts.
/**
 * What a roll's flat bonus is made of ("[wis] WIS +1 | Proficiency +2"), as the page that rolls or the server worked it out
 * (`terms` of `dice.roll`), kept in the roll's breakdown and shown in the opened log row. Pure, on both sides. Nothing here
 * guesses: terms that do not add up to what was rolled give null, and the roll shows its total alone. They name the
 * creature's items, features and effects, so the server sends them to the roller and the GMs only (utils/logVisibility.ts).
 */

import { ITEM_KIND_SYMBOLS } from '../../termElement';
import { FIFTH_EDITION_ABILITY_NAMES, FIFTH_EDITION_SKILLS, type BreakdownTerm, type TermKind } from '../fifthEdition';
import { signedTerms } from './damageParts';
import { rollDiceTerms, sourceTerm, type SourcedModifier } from './evaluate';
import type { StatTarget } from './model';
import { readDamageType } from './res';
import { FEATURE_KINDS } from './srdFeatures';

/** A term of a roll; `dice` where it adds dice and no number (Bless "1d4", Bane "-1d4"): its amount is then 0. */
export type RollTerm = BreakdownTerm & { dice?: string };

export const MAX_ROLL_TERMS = 12;
const MAX_LABEL = 60;

/** A feature's or an item's name as a term's label: without what stands in brackets, as long as a label may be. One label too long would drop the roll's whole list. */
export const termLabel = (name: string): string => (name.replace(/\s*\([^()]*\)/g, '').trim() || name.trim()).slice(0, MAX_LABEL).trim();
const MAX_KEY = 40;
const MAX_AMOUNT = 999;
const KINDS: Record<TermKind, true> = {
  ability: true, proficiency: true, expertise: true, skill: true, save: true, die: true, damage: true, ac: true, hp: true,
  speed: true, distance: true, spell: true, item: true, feature: true, effect: true, condition: true,
};

const among = (list: readonly string[], key: string) => list.includes(key);

/** Whether `key` is one the makers of terms give a term of this kind: its symbol is looked up by it, on the page of everyone the roll is sent to. */
function keyFits(kind: unknown, key: string): boolean {
  switch (kind) {
    case 'ability': return among(FIFTH_EDITION_ABILITY_NAMES, key);
    case 'skill': return FIFTH_EDITION_SKILLS.some((s) => s.key === key);
    case 'damage': return readDamageType(key) !== null;
    // A die's key is its size or its damage type.
    case 'die': return /^\d+$/.test(key) || readDamageType(key) !== null;
    case 'item': return among(ITEM_KIND_SYMBOLS, key);
    case 'feature': return /^class:./.test(key) || among(FEATURE_KINDS, key);
    case 'speed': return among(['fly', 'swim', 'climb', 'burrow'], key);
    case 'condition': return key === 'exhaustion';
    default: return false;
  }
}

/** One term with the known fields alone, or null where it is none. */
function readTerm(raw: unknown): RollTerm | null {
  if (!raw || typeof raw !== 'object') return null;
  const { label, amount, kind, key, base, dice } = raw as Record<string, unknown>;
  const name = typeof label === 'string' ? label.trim() : '';
  if (!name || name.length > MAX_LABEL) return null;
  if (typeof amount !== 'number' || !Number.isInteger(amount) || Math.abs(amount) > MAX_AMOUNT) return null;
  if (kind !== undefined && (typeof kind !== 'string' || !Object.keys(KINDS).includes(kind))) return null;
  if (key !== undefined && (typeof key !== 'string' || key.length > MAX_KEY || !keyFits(kind, key))) return null;
  if (base !== undefined && base !== true) return null;
  if (dice !== undefined && (typeof dice !== 'string' || amount !== 0)) return null;
  return {
    label: name, amount,
    ...(kind !== undefined && { kind: kind as TermKind }), ...(key !== undefined && { key }), ...(base && { base }), ...(dice !== undefined && { dice }),
  };
}

/** The terms of a request or a stored event as they came, whatever they add up to; null where one is none or there are none or too many. */
export function readRollTerms(raw: unknown): RollTerm[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_ROLL_TERMS) return null;
  const terms = raw.map(readTerm);
  return terms.every((t) => t !== null) ? terms : null;
}

/** The dice effects add to or take off a roll of these targets (evaluate.ts rollDiceTerms) as terms, each with the symbol of its source. */
export const effectDiceTerms = (targets: readonly StatTarget[], mods: readonly SourcedModifier[], data: unknown, vsMarked = false): Array<RollTerm & { dice: string }> =>
  mods.flatMap((m) => rollDiceTerms(targets, [m], data, vsMarked).map(({ dice }) => ({ ...sourceTerm(m.source, 0), dice })));

/**
 * The terms where they are sound for `expression`, else null: at most 12, their numbers adding up to the expression's own, and
 * the dice of a term among its dice. A typed total ("17") has no dice, so no terms fit it.
 */
export function soundRollTerms(raw: unknown, expression: string): RollTerm[] | null {
  const terms = readRollTerms(raw);
  const rolled = signedTerms(expression);
  if (!terms || !rolled) return null;
  const dice = rolled.flatMap(({ sign, term }) => (term.includes('d') ? [`${sign < 0 ? '-' : ''}${term}`] : []));
  if (dice.length === 0) return null;
  for (const term of terms) {
    if (term.dice === undefined) continue;
    const at = dice.indexOf(term.dice);
    if (at < 0) return null;
    dice.splice(at, 1);
  }
  const flat = rolled.reduce((sum, { sign, term }) => (term.includes('d') ? sum : sum + sign * Number(term)), 0);
  return terms.reduce((sum, t) => sum + t.amount, 0) === flat ? terms : null;
}
