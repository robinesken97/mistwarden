// Added for Mistwarden on 2026-12-21. Duplicated directory: see model.ts.
/**
 * A lasting change on a character, entered by the DM: a lowered hit point
 * maximum, an ability score lowered or set, a resistance or an immunity, or a
 * curse by its name, with where it came from, how it ends and when it was given.
 *
 * It is one entry of the sheet's `activeEffects` with a `lasting` mark, so
 * every reader of the sheet counts it (evaluate.ts), and it goes with the
 * sheet into an export, an import and a copy. What it does is a plain modifier:
 * a negative `hpMax` or `score.*` bonus, a `set` on a score, a `resist` or a
 * `conditionImmunity`. Two from the same source add up: each is its own entry.
 * A curse changes no number of the sheet, but one with a `daily` loss takes
 * that off the hit point maximum for every 24 hours that pass (mummy rot).
 * Who may give or remove one is the server's (backend services/lastingChanges.ts).
 */

import { ABILITY_LABELS } from '../fifthEdition';
import type { AbilityKey, DamageType, EffectCondition, Modifier } from './model';

/** How a lasting change ends: a short or long rest (`shortRest`), a long rest, one of the two spells (SRD 5.1), or only by the DM's hand. The DM may end any of them by hand. */
export const LASTING_ENDS = ['shortRest', 'longRest', 'greaterRestoration', 'removeCurse', 'manual'] as const;
export type LastingEnd = (typeof LASTING_ENDS)[number];
/** The ends that are a spell, cast on the character at the table. */
export const LASTING_SPELLS = ['greaterRestoration', 'removeCurse'] as const;
export type LastingSpell = (typeof LASTING_SPELLS)[number];
export const LASTING_SPELL_NAMES: Readonly<Record<LastingSpell, string>> = { greaterRestoration: 'Greater Restoration', removeCurse: 'Remove Curse' };
/** The end a spell of this name is, or null. */
export const lastingSpellOf = (name: string): LastingSpell | null => LASTING_SPELLS.find((by) => LASTING_SPELL_NAMES[by].toLowerCase() === name.trim().toLowerCase()) ?? null;

/** The dice of a `daily` loss: "3d6". */
export const LASTING_DICE = /^[1-9]\d?d(?:4|6|8|10|12|20)$/;

/** What marks an active effect as a lasting change. `givenAt`: an ISO date and time. `daily`: the dice its hit point maximum loses every 24 hours, and the minutes passed since the last ones. */
export interface LastingMark { ends: LastingEnd; givenAt: string; daily?: { dice: string; minutes: number } }

/** What a lasting change does. A condition has no resistance in SRD 5.1, only an immunity. */
export type LastingChange =
  | { kind: 'hpMax'; reduceBy: number }
  | { kind: 'score'; ability: AbilityKey; reduceBy: number }
  | { kind: 'score'; ability: AbilityKey; setTo: number }
  | { kind: 'damage'; level: 'resistance' | 'immunity'; damage: DamageType }
  | { kind: 'condition'; immuneTo: EffectCondition }
  | { kind: 'curse'; name: string; daily?: string };

/** A lasting change as the sheet keeps it, among its active effects. */
export interface LastingEntry {
  id: string;
  name: string;
  source: string;
  until: 'short' | 'long' | 'manual';
  modifiers: Modifier[];
  lasting: LastingMark;
}

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** The change as a modifier the evaluator reads; null for a curse, which is only its name. */
export function lastingModifier(change: LastingChange): Modifier | null {
  switch (change.kind) {
    case 'hpMax': return { kind: 'bonus', target: 'hpMax', amount: -change.reduceBy };
    case 'score': return 'setTo' in change
      ? { kind: 'set', target: `score.${change.ability}`, value: change.setTo }
      : { kind: 'bonus', target: `score.${change.ability}`, amount: -change.reduceBy };
    case 'damage': return { kind: 'resist', damage: [change.damage], level: change.level };
    case 'condition': return { kind: 'conditionImmunity', conditions: [change.immuneTo] };
    case 'curse': return null;
  }
}

/** What the change says it is: "Hit point maximum reduced by 7", "Strength set to 1", "Immunity to poison damage". */
export function lastingName(change: LastingChange): string {
  switch (change.kind) {
    case 'hpMax': return `Hit point maximum reduced by ${change.reduceBy}`;
    case 'score': return `${ABILITY_LABELS[change.ability]} ${'setTo' in change ? `set to ${change.setTo}` : `reduced by ${change.reduceBy}`}`;
    case 'damage': return `${change.level === 'resistance' ? 'Resistance' : 'Immunity'} to ${change.damage} damage`;
    case 'condition': return `Immunity to being ${change.immuneTo}`;
    case 'curse': return change.name;
  }
}

export type LastingKind = 'hpMax' | 'scoreLower' | 'scoreSet' | 'damage' | 'condition' | 'curse';

/** What kind of change an entry is: it keeps only what it does. A curse changes nothing, or takes a daily loss. */
export function lastingKind({ modifiers: [first], lasting }: LastingEntry): LastingKind {
  if (!first || lasting.daily) return 'curse';
  if (first.kind === 'bonus') return first.target === 'hpMax' ? 'hpMax' : 'scoreLower';
  if (first.kind === 'set') return 'scoreSet';
  return first.kind === 'resist' ? 'damage' : 'condition';
}

/**
 * Whether a casting of `by` can end this entry (SRD 5.1): both spells a curse; Greater Restoration also a reduction of an
 * ability score or of the hit point maximum; each whatever is marked for it. A score set counts only where marked: whether it
 * lowered the score is not on the entry.
 */
export function endedBySpell(entry: LastingEntry, by: LastingSpell): boolean {
  const kind = lastingKind(entry);
  return entry.lasting.ends === by || kind === 'curse' || (by === 'greaterRestoration' && (kind === 'hpMax' || kind === 'scoreLower'));
}

/** The score an entry's modifier is about, and by or to how much; null for one about no score. */
export function lastingScore({ modifiers: [first] }: LastingEntry): { ability: AbilityKey; amount: number } | null {
  if ((first?.kind !== 'bonus' && first?.kind !== 'set') || !first.target.startsWith('score.')) return null;
  const amount = first.kind === 'bonus' ? first.amount : first.value;
  return typeof amount === 'number' ? { ability: first.target.slice(6) as AbilityKey, amount: Math.abs(amount) } : null;
}

/** The entry for a change. `until` says the rest that ends it to every reader of an active effect. */
export function lastingEntry(change: LastingChange, given: { id: string; source: string; ends: LastingEnd; givenAt: string }): LastingEntry {
  const modifier = lastingModifier(change);
  return {
    id: given.id, name: lastingName(change), source: given.source, until: given.ends === 'shortRest' ? 'short' : given.ends === 'longRest' ? 'long' : 'manual',
    modifiers: modifier ? [modifier] : [], lasting: { ends: given.ends, givenAt: given.givenAt, ...(change.kind === 'curse' && change.daily && { daily: { dice: change.daily, minutes: 0 } }) },
  };
}

/** Whether a rest ends it: a long rest ends what a short one does. */
export const endedByRest = ({ lasting: { ends } }: LastingEntry, rest: 'short' | 'long'): boolean => ends === 'shortRest' || (ends === 'longRest' && rest === 'long');

const DAY = 1440;

/** An entry with a `daily` loss after `minutes` more, and how many times 24 hours were full. */
export function lastingAfter(entry: LastingEntry, minutes: number): { entry: LastingEntry; days: number } {
  const { daily } = entry.lasting;
  if (!daily) return { entry, days: 0 };
  const passed = daily.minutes + minutes;
  return { entry: { ...entry, lasting: { ...entry.lasting, daily: { ...daily, minutes: passed % DAY } } }, days: Math.floor(passed / DAY) };
}

/** The entry with `by` more off the hit point maximum, as one modifier, no lower than a stored amount goes (validators/effects.ts formulaSchema). */
export function loweredFurther(entry: LastingEntry, by: number): LastingEntry {
  const held = entry.modifiers.reduce((sum, m) => (m.kind === 'bonus' && m.target === 'hpMax' && typeof m.amount === 'number' ? sum + m.amount : sum), 0);
  return { ...entry, modifiers: [...entry.modifiers.filter((m) => !(m.kind === 'bonus' && m.target === 'hpMax')), { kind: 'bonus', target: 'hpMax', amount: Math.max(-999, held - by) }] };
}

/** Whether an active effect is a lasting change. */
export const isLasting = (entry: unknown): entry is LastingEntry => (LASTING_ENDS as readonly unknown[]).includes(rec(rec(entry).lasting).ends);

/** The lasting changes on a sheet, in the order they were given. */
export function lastingChanges(sheet: unknown): LastingEntry[] {
  const effects = rec(sheet).activeEffects;
  return Array.isArray(effects) ? effects.filter(isLasting) : [];
}

/** The sheet without the lasting changes `ends` names, and those ended; the same sheet where it names none. Every other effect stays. */
export function withoutLasting<T>(sheet: T, ends: (entry: LastingEntry) => boolean): { sheet: T; ended: LastingEntry[] } {
  const ended = lastingChanges(sheet).filter(ends);
  if (ended.length === 0) return { sheet, ended };
  const gone = new Set<unknown>(ended);
  return { sheet: { ...rec(sheet), activeEffects: (rec(sheet).activeEffects as unknown[]).filter((e) => !gone.has(e)) } as T, ended };
}
