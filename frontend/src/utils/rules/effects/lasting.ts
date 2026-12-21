// Added for Mistwarden on 2026-12-21. Duplicated directory: see model.ts.
/**
 * A lasting change on a character, entered by the DM: a lowered hit point
 * maximum, an ability score lowered or set, a resistance or an immunity, with
 * where it came from, how it ends and when it was given.
 *
 * It is one entry of the sheet's `activeEffects` with a `lasting` mark, so
 * every reader of the sheet counts it (evaluate.ts), and it goes with the
 * sheet into an export, an import and a copy. What it does is a plain modifier:
 * a negative `hpMax` or `score.*` bonus, a `set` on a score, a `resist` or a
 * `conditionImmunity`. Two from the same source add up: each is its own entry.
 * Who may give or remove one is the server's (backend services/lastingChanges.ts).
 */

import { ABILITY_LABELS } from '../fifthEdition';
import { effectiveMaxHitPoints } from '../hitPoints';
import { collectModifiers, hpMaxBonus } from './evaluate';
import type { AbilityKey, DamageType, Effect, EffectCondition, Modifier } from './model';

/** How a lasting change ends: a long rest, one of the two spells (SRD 5.1), or only by the DM's hand. The DM may end any of them by hand. */
export const LASTING_ENDS = ['longRest', 'greaterRestoration', 'removeCurse', 'manual'] as const;
export type LastingEnd = (typeof LASTING_ENDS)[number];
/** The ends that are a spell, cast on the character at the table. */
export const LASTING_SPELLS = ['greaterRestoration', 'removeCurse'] as const;
export type LastingSpell = (typeof LASTING_SPELLS)[number];

/** What marks an active effect as a lasting change. `givenAt`: an ISO date and time. */
export interface LastingMark { ends: LastingEnd; givenAt: string }

/** What a lasting change does. A condition has no resistance in SRD 5.1, only an immunity. */
export type LastingChange =
  | { kind: 'hpMax'; reduceBy: number }
  | { kind: 'score'; ability: AbilityKey; reduceBy: number }
  | { kind: 'score'; ability: AbilityKey; setTo: number }
  | { kind: 'damage'; level: 'resistance' | 'immunity'; damage: DamageType }
  | { kind: 'condition'; immuneTo: EffectCondition };

/** A lasting change as the sheet keeps it, among its active effects. */
export interface LastingEntry {
  id: string;
  name: string;
  source: string;
  until: 'long' | 'manual';
  modifiers: Modifier[];
  lasting: LastingMark;
}

const rec = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** The change as a modifier the evaluator reads. */
export function lastingModifier(change: LastingChange): Modifier {
  switch (change.kind) {
    case 'hpMax': return { kind: 'bonus', target: 'hpMax', amount: -change.reduceBy };
    case 'score': return 'setTo' in change
      ? { kind: 'set', target: `score.${change.ability}`, value: change.setTo }
      : { kind: 'bonus', target: `score.${change.ability}`, amount: -change.reduceBy };
    case 'damage': return { kind: 'resist', damage: [change.damage], level: change.level };
    case 'condition': return { kind: 'conditionImmunity', conditions: [change.immuneTo] };
  }
}

/** What the change says it is: "Hit point maximum reduced by 7", "Strength set to 1", "Immunity to poison damage". */
export function lastingName(change: LastingChange): string {
  switch (change.kind) {
    case 'hpMax': return `Hit point maximum reduced by ${change.reduceBy}`;
    case 'score': return `${ABILITY_LABELS[change.ability]} ${'setTo' in change ? `set to ${change.setTo}` : `reduced by ${change.reduceBy}`}`;
    case 'damage': return `${change.level === 'resistance' ? 'Resistance' : 'Immunity'} to ${change.damage} damage`;
    case 'condition': return `Immunity to being ${change.immuneTo}`;
  }
}

/** The entry for a change. `until` says the rest that ends it to every reader of an active effect. */
export function lastingEntry(change: LastingChange, given: { id: string; source: string; ends: LastingEnd; givenAt: string }): LastingEntry {
  return {
    id: given.id, name: lastingName(change), source: given.source, until: given.ends === 'longRest' ? 'long' : 'manual',
    modifiers: [lastingModifier(change)], lasting: { ends: given.ends, givenAt: given.givenAt },
  };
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

/** What effects take off the hit point maximum in all, 0 or less: the sheet's own and those `applied` from outside. An effect that raises it counts against a drain. */
export const hpMaxLoweredBy = (sheet: unknown, applied?: readonly Effect[]): number => Math.min(0, hpMaxBonus(sheet, collectModifiers({ sheet, applied })));

/**
 * The sheet with its current hit points no higher than a lowered maximum
 * (hitPoints.ts effectiveMaxHitPoints). The stored maximum is never written.
 * The same sheet where nothing lowers the maximum, or they fit.
 */
export function cappedAtLoweredMaximum<T>(sheet: T, applied?: readonly Effect[]): T {
  const hp = rec(rec(sheet).hp);
  if (typeof hp.maximum !== 'number') return sheet;
  const lowered = hpMaxLoweredBy(sheet, applied);
  if (lowered === 0) return sheet;
  const max = effectiveMaxHitPoints(hp.maximum, lowered);
  // A sheet that keeps no current hit points is at its stored maximum.
  const current = typeof hp.current === 'number' ? hp.current : hp.maximum;
  return current > max ? ({ ...rec(sheet), hp: { ...hp, current: max } } as T) : sheet;
}
