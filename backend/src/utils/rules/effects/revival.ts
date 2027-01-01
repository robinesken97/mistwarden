// Added for Mistwarden on 2026-12-13. Duplicated directory: see model.ts.
/**
 * Death and coming back, SRD 5.1: what the revival spells give back and the
 * penalty they leave, as data, plus the penalty's decay. SRD names only;
 * Reincarnate rolls a table (srdTables.ts) and is not here. Keyed by the
 * spell's lower-case name. Hints are paraphrased, not the spell's text.
 */

import type { Modifier } from './model';

export interface Revival {
  /** Hit points the creature returns with: 1, or all of them. */
  hp: 1 | 'full';
  /** The penalty to attack rolls, saving throws and ability checks; it falls by 1 after each long rest. 0 for none. */
  penalty: number;
  /** How long the creature may have been dead. */
  within: string;
}

const SRD_REVIVALS: Readonly<Record<string, Revival>> = {
  revivify: { hp: 1, penalty: 0, within: 'up to 1 minute' },
  'raise dead': { hp: 1, penalty: 4, within: 'up to 10 days' },
  resurrection: { hp: 'full', penalty: 4, within: 'up to a century' },
  'true resurrection': { hp: 'full', penalty: 0, within: 'up to 200 years' },
};

/** The revival an SRD spell gives, or undefined for any other spell. */
export const revival = (spell: string): Revival | undefined => SRD_REVIVALS[spell.trim().toLowerCase()];

/** The name of the sheet effect that carries the penalty. */
export const REVIVAL_PENALTY_NAME = 'Returned from death';

/** A stable creature: the SRD's 1d4 hours until it regains 1 hit point (a line, not a clock). */
export const STABLE_HINT = 'Stable: regains 1 hit point after 1d4 hours if left alone';

/** The penalty as modifiers: `-penalty` on all attack rolls, saving throws and ability checks. */
export const revivalPenaltyModifiers = (penalty: number): Modifier[] =>
  (['attack.all', 'save.all', 'check.all'] as const).map((target) => ({ kind: 'bonus', target, amount: -penalty }));

/** What the penalty says on the sheet: "-3 to attack rolls, saving throws and ability checks, 1 less after each long rest". */
export const revivalPenaltyNote = (penalty: number): string => `-${penalty} to attack rolls, saving throws and ability checks, 1 less after each long rest`;

/** The penalty still held: the largest of the numeric negative bonuses, or 0. */
export const revivalPenaltyOf = (modifiers: readonly Modifier[] | undefined): number =>
  (modifiers ?? []).reduce((worst, m) => (m.kind === 'bonus' && typeof m.amount === 'number' && m.amount < 0 ? Math.max(worst, -m.amount) : worst), 0);

/** The modifiers after a long rest: each negative bonus one nearer 0, none left when the penalty is gone. */
export const fadedModifiers = (modifiers: readonly Modifier[]): Modifier[] =>
  modifiers.flatMap((m) => (m.kind === 'bonus' && typeof m.amount === 'number' && m.amount < 0 ? (m.amount + 1 < 0 ? [{ ...m, amount: m.amount + 1 }] : []) : [m]));

/** The line a cast of a death spell adds to the log, or null for another spell. */
export function deathSpellHint(spell: string): string | null {
  const name = spell.trim().toLowerCase();
  if (name === 'spare the dying') return 'a creature at 0 hit points becomes stable';
  if (name === 'gentle repose') return "days under it do not count against Raise Dead's time limit";
  const r = revival(name);
  if (!r) return null;
  return `a creature dead ${r.within} returns with ${r.hp === 'full' ? 'all its hit points' : '1 hit point'}${r.penalty ? `, ${revivalPenaltyNote(r.penalty)}` : ''}`;
}

/** An effect of a sheet as the penalty reads it. */
interface Held { fades?: boolean; modifiers?: Modifier[] }

/**
 * `sheet` of a creature that came back: its death saves cleared and, with `penalty`, the revival penalty as one effect that
 * fades with long rests. A penalty already held is replaced only by a bigger one. Its hit points are the caller's.
 */
export function revivedSheet<T>(sheet: T, source: string, id: string, penalty = 0): T {
  const revived = { ...sheet, deathSaves: { successes: 0, failures: 0 } } as T & { activeEffects?: Held[] };
  if (!penalty) return revived;
  const held = (revived.activeEffects ?? []).find((e) => e.fades);
  if (held && revivalPenaltyOf(held.modifiers) >= penalty) return revived;
  const rest = (revived.activeEffects ?? []).filter((e) => e !== held);
  return { ...revived, activeEffects: [...rest, { id, name: REVIVAL_PENALTY_NAME, source, until: 'manual', note: revivalPenaltyNote(penalty), modifiers: revivalPenaltyModifiers(penalty), fades: true }] };
}
