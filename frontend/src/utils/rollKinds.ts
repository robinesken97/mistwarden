/**
 * What a roll in the dice log is: its kind (the coloured word and edge), its
 * label (what it is for, without that word), its mode (advantage or
 * disadvantage, only for exactly 2d20 keeping one) and its critical text.
 */

import type { DiceRollBreakdown } from '@/types';
import { DAMAGE_TYPES, type DamageType } from '@/utils/rules/effects/model';
import { damageByType, soundDamageParts, type TypedRoll } from '@/utils/rules/effects/damageParts';

// As the server's (validators/dice.ts, which its contract test holds to this list): the page sends the kind it reads off a purpose ("Cure Wounds Healing": heal).
export const ROLL_KINDS = ['attack', 'save', 'check', 'damage', 'initiative', 'hitdie', 'custom', 'heal'] as const;
export type RollKind = (typeof ROLL_KINDS)[number];

/** The word the log shows for each kind; a roll with none shows "Roll". */
export const KIND_WORD: Record<RollKind, string> = {
  attack: 'Attack', save: 'Save', check: 'Check', damage: 'Damage',
  initiative: 'Initiative', hitdie: 'Hit Die', custom: 'Roll', heal: 'Heal',
};

const MODE_SUFFIX = /\s*\((Advantage|Disadvantage|Fortune|Misfortune)\)\s*$/;
// The mode the rules gave and why (rollModes.ts): "(Disadvantage: Poisoned)", "(Normal: Invisible, Poisoned cancel)". The pill shows the mode; the label keeps the reason.
const RULED_SUFFIX = /\s*\((?:Advantage|Disadvantage|Fortune|Misfortune|Normal|Automatic failure):\s*([^)]+)\)\s*$/;
const withoutMode = (purpose: string) => purpose.replace(MODE_SUFFIX, '').replace(RULED_SUFFIX, '');
const reasonOf = (purpose: string) => purpose.match(RULED_SUFFIX)?.[1].trim();

// Old rows (and other clients) carry only the purpose: read its kind word,
// which ends it or comes before a variant ("(Two-handed)", " 2").
const SUFFIXES: Array<[RegExp, RollKind]> = [
  // First: a weapon's own name may hold the others ("Power Strike (Greatsword) Damage (slashing)").
  [/^(.+?)\s+Damage(\s*\(.*\)|\s+\d+)?$/, 'damage'],
  [/^(.+?)\s+(?:Attack|Strike)(\s*\(.*\)|\s+\d+)?$/, 'attack'],
  [/^(.+?)\s+(?:Saving Throw|Save)(\s*\(.*\)|\s+\d+)?$/, 'save'],
  [/^(.+?)\s+Check(\s*\(.*\)|\s+\d+)?$/, 'check'],
  // Only a healing spell's cast (healPurpose with its line: a slot level or a term), so an item named "Potion of Healing" stays a plain roll.
  [/^(.+?)\s+Healing(\s*\((?:\d+(?:st|nd|rd|th) level|[^()]*\s[+-]\d)[^()]*\))$/, 'heal'],
  [/^(.+?)\s+Initiative()$/, 'initiative'],
];

/**
 * A label in its parts: what was rolled, and the rules' reason the label keeps after " · " ("Quarterstaff · Poisoned"),
 * for a log to show the reason muted. The reason is taken only where the purpose names it.
 */
export function splitReason(label: string, purpose?: string | null): { what: string; reason?: string } {
  const reason = reasonOf((purpose ?? '').trim());
  return reason && label.endsWith(` · ${reason}`) ? { what: label.slice(0, -(reason.length + 3)), reason } : { what: label };
}

/** The kind and label a roll shows: its own, else read off its purpose. */
export function rollKindLabel(roll: { kind?: string | null; label?: string | null; purpose?: string | null }): { kind: RollKind | null; label: string } {
  const purpose = (roll.purpose ?? '').trim();
  if (roll.kind && (ROLL_KINDS as readonly string[]).includes(roll.kind)) {
    const bare = withoutMode(purpose);
    return { kind: roll.kind as RollKind, label: roll.label?.trim() || (roll.kind === 'initiative' && bare === 'Initiative' ? '' : bare) };
  }
  const reason = reasonOf(purpose);
  const read = labelOf(withoutMode(purpose));
  return reason ? { ...read, label: `${read.label} · ${reason}` } : read;
}

function labelOf(bare: string): { kind: RollKind | null; label: string } {
  // A percentile skill or weapon roll: "Climb — target: 45%", "Rifle Attack — Firearms target: 50%".
  const pct = bare.match(/^(.+?)\s+—\s+(?:.*?\s+)?target:\s*(\d+)%$/);
  if (pct) {
    const attack = pct[1].match(/^(.+?)\s+Attack$/);
    return { kind: attack ? 'attack' : 'check', label: `${attack ? attack[1] : pct[1]} · target ${pct[2]} %` };
  }
  if (/^Spend a Hit Die\b/.test(bare)) return { kind: 'hitdie', label: bare.replace(/^Spend a Hit Die\s*/, '').replace(/^\((.*)\)$/, '$1') };
  // The sheet's own initiative roll names nothing beside its kind.
  if (bare === 'Initiative') return { kind: 'initiative', label: '' };
  for (const [re, kind] of SUFFIXES) {
    const m = bare.match(re);
    if (m) return { kind, label: `${m[1]}${m[2] ?? ''}`.trim() };
  }
  return { kind: null, label: bare };
}

// A JSON column: an old or imported row may come without `rolls`.
const diceOf = (breakdown: DiceRollBreakdown | undefined) => (Array.isArray(breakdown?.rolls) ? breakdown.rolls.filter((r) => r.type === 'dice') : []);

/** Advantage or disadvantage: the roll's d20 term is 2d20 (3d20 with a feature's third die) keeping one (2d20dl1 is the same as kh1, dh1 as kl1); the other terms (Bless's 1d4) do not matter. As the server's d20Mode reads it. */
export function rollMode(breakdown: DiceRollBreakdown | undefined): 'advantage' | 'disadvantage' | null {
  const d20 = diceOf(breakdown).find((r) => r.sides === 20);
  const m = (d20?.notation ?? '').match(/^[23]d20(kh|kl|dl|dh)1$/i);
  if (!m) return null;
  return /^(kh|dl)$/i.test(m[1]) ? 'advantage' : 'disadvantage';
}

/** One signed term of a plain sum: "+1d6", "-2", "4d6kh3". */
const SIGNED_TERM = /[+-]?[^+-]+/g;
const DICE_TERM = /^\d*d\d+(?:k[hl]\d+|d[lh]\d+)?$/i;

/**
 * The expression as the log prints it, in one readable form at every width: dice terms first, each as written (a kept or
 * dropped suffix stays: 4d6kh3), then the flat parts added into one signed number ("2d8+4+1d6" reads "2d8 + 1d6 + 4",
 * "1d20+3-1" "1d20 + 2"); a flat part of 0 is no bonus. An advantage roll's 2d20kh1 reads 1d20. An expression that is not
 * a plain sum of dice and numbers (a product, a bracket, anything the parser takes that is not these) is shown as written.
 */
export function displayExpression(expression: string, breakdown?: DiceRollBreakdown): string {
  const written = rollMode(breakdown) ? expression.replace(/^[23]d20(?:k[hl]|d[lh])1/i, '1d20') : expression;
  const tokens = written.replace(/\s+/g, '').match(SIGNED_TERM);
  if (!tokens || tokens.join('') !== written.replace(/\s+/g, '')) return written;
  const dice: Array<{ negative: boolean; term: string }> = [];
  let flat = 0;
  for (const token of tokens) {
    const negative = token.startsWith('-');
    const term = token.replace(/^[+-]/, '');
    if (/^\d+$/.test(term)) flat += negative ? -Number(term) : Number(term);
    else if (DICE_TERM.test(term)) dice.push({ negative, term });
    else return written;
  }
  const head = dice.map(({ negative, term }, i) => `${i === 0 ? (negative ? '-' : '') : negative ? ' - ' : ' + '}${term}`).join('');
  if (dice.length === 0) return String(flat);
  return flat === 0 ? head : `${head}${flat > 0 ? ' + ' : ' - '}${Math.abs(flat)}`;
}

/** The dice terms of a plain sum, in the order written (signs and spaces ignored). */
const diceTermsOf = (expression: string): string[] => (expression.replace(/\s+/g, '').match(SIGNED_TERM) ?? []).map((t) => t.replace(/^[+-]/, '')).filter((t) => DICE_TERM.test(t));

/**
 * The damage type of each dice term of the formula displayExpression prints, in that order: displayExpression keeps the dice
 * terms in the order stored and only folds the flat parts, so the n-th printed term is the n-th dice term of the stored
 * expression. A roll stored with parts (damageParts.ts) says which part each term is in (a part is a run of terms, their
 * expressions joined are the roll's); a roll from before the parts, which damageByType reads as one type, gives every term
 * that type. `null` for a term whose part has no type; the whole result `null` (no symbols at all) where damageByType does
 * not read the roll whole, or the terms do not add up to the stored expression's. Never a guess.
 */
export function damageTermTypes(roll: TypedRoll & { expression: string }): Array<DamageType | null> | null {
  const read = damageByType(roll);
  if (!read) return null;
  const expression = roll.breakdown?.expression ?? roll.expression;
  const own = roll.breakdown?.parts == null ? null : soundDamageParts(roll.breakdown.parts, expression);
  const terms = diceTermsOf(expression);
  const types = own
    ? own.flatMap((part) => diceTermsOf(part.expression).map(() => part.type))
    : terms.map(() => read[0]?.type ?? null);
  return types.length === terms.length ? types : null;
}

/** A roll a condition failed outright (rollModes.ts autoFailRoll): logged with no dice, its purpose naming why. */
export const autoFailed = (purpose: string | null | undefined): boolean => /\(Automatic failure:[^)]*\)\s*$/.test(purpose ?? '');

/** The number the roll's one d20 shows (an advantage roll's kept die), or null where there is not exactly one. */
export function keptD20(breakdown: DiceRollBreakdown | undefined): number | null {
  // The dice beside it (Bless, Bane) do not matter.
  const dice = diceOf(breakdown).filter((r) => r.sides === 20);
  if (dice.length !== 1) return null;
  const kept = dice[0].kept ?? dice[0].results ?? [];
  return kept.length === 1 ? kept[0] : null;
}

/** The critical text under the total: only where keptD20 reads a die, never for damage. Two lines, always. */
export function critText(kind: RollKind | null, breakdown: DiceRollBreakdown | undefined): { text: string; tone: 'success' | 'danger'; face: 20 | 1 } | null {
  if (kind === 'damage') return null;
  const d20 = keptD20(breakdown);
  if (d20 === 20) return { text: kind === 'attack' ? 'Critical\nHit!' : 'Critical\nSuccess!', tone: 'success', face: 20 };
  if (d20 === 1) return { text: 'Critical\nMiss!', tone: 'danger', face: 1 };
  return null;
}

/** A term chip of a damage or heal roll: the ability modifier ("WIS +3", muted), a feature's bonus ("Disciple of Life +4", brand) or a feature that counted the dice at their highest (ok). */
export interface RollTerm {
  text: string;
  tone: 'brand' | 'ok' | 'muted';
}

/**
 * A damage or heal roll's label in its parts, read from the line its purpose
 * carries in brackets (rollPurposes.ts: "Cure Wounds (2nd level, WIS +3,
 * Disciple of Life +4, Supreme Healing: highest)"): what was rolled, the slot level as a
 * muted "at 2nd level", the terms as chips, and a damage type named on its
 * own ("Longsword (piercing)"), for the log's header icon. Anything else in
 * the brackets stays in `what` ("Longsword (Two-handed)"). Other kinds, and a
 * label without brackets, come back whole.
 */
export function rollParts(kind: RollKind | null, label: string): { what: string; at?: string; terms: RollTerm[]; damageTypes?: DamageType[] } {
  const m = label.match(/^(.*?)\s*\(([^()]*)\)$/);
  if (!m || (kind !== 'damage' && kind !== 'heal')) return { what: label, terms: [] };
  const rest: string[] = [];
  const terms: RollTerm[] = [];
  let at: string | undefined;
  // Every type named, in order: a weapon's and its riders' ("Longbow (piercing, radiant, Divine Favor +1d4)").
  const damageTypes: DamageType[] = [];
  for (const part of m[2].split(',').map((p) => p.trim()).filter(Boolean)) {
    const lower = part.toLowerCase();
    const highest = part.match(/^(.+):\s*highest$/);
    if (/^\d+(st|nd|rd|th) level$/.test(part)) at = `at ${part}`;
    else if (highest) terms.push({ text: `${highest[1]}, maximised`, tone: 'ok' });
    // The spellcasting ability's modifier of a heal ("WIS +3"): a plain term, not a feature's.
    else if (/^(STR|DEX|CON|INT|WIS|CHA) [+-]\d+$/.test(part)) terms.push({ text: part, tone: 'muted' });
    // A feature's or rider's term: "Disciple of Life +4", "Hunter's Mark +1d6".
    else if (/\s[+-]\d+(d\d+)?$/.test(part)) terms.push({ text: part, tone: 'brand' });
    else if ((DAMAGE_TYPES as readonly string[]).includes(lower)) { if (!damageTypes.includes(lower as DamageType)) damageTypes.push(lower as DamageType); }
    else rest.push(part);
  }
  return { what: rest.length ? `${m[1]} (${rest.join(', ')})` : m[1], ...(at ? { at } : {}), terms, ...(damageTypes.length ? { damageTypes } : {}) };
}
