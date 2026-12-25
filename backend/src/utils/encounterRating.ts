// Added for Mistwarden on 2026-12-26.
/**
 * How hard an encounter is for a party, by a table the administrator stored
 * (validators/encounter.ts). Pure: no database, and no number of its own.
 */

import { FACTOR_SCALE, type EncounterTableData } from '../validators/encounter';
import { splitXp } from './xpAward';

/** `count` creatures of one kind: `points` each, null where they are worth nothing known; `leftOut` of the number the factor is read by. */
export interface RatedCreature { count: number; points: number | null; leftOut?: boolean }

export interface EncounterRating {
  /** The creatures' XP, added up. */
  rawXp: number;
  /** How many creatures the factor is read by. */
  counted: number;
  factor: number;
  /** Places in the table's `factors`, from 0: by the number of creatures, and after the party's size moved it. */
  rung: { before: number; after: number };
  /** Raw XP times the factor, rounded down. */
  adjustedXp: number;
  /** Where each of the four steps begins for this party. */
  thresholds: Array<{ name: string; xp: number }>;
  /** The highest step reached; null below the first. */
  step: { index: number; name: string } | null;
  /** An equal share of the raw XP, rounded down, and what is left over. */
  perCharacter: { each: number; rest: number };
  /** The party's day, and the part of it this takes (0.5 is half); null where the table has none. */
  day: { budget: number; share: number } | null;
}

const within = (n: number) => (r: { from: number; to: number | null }) => n >= r.from && (r.to === null || n <= r.to);

/** `levels`: one of 1 to 20 for each character of the party, at least one. */
export function rateEncounter(table: EncounterTableData, creatures: readonly RatedCreature[], levels: readonly number[]): EncounterRating {
  const rawXp = creatures.reduce((sum, c) => sum + c.count * (c.points ?? 0), 0);
  const counted = creatures.reduce((n, c) => n + (c.leftOut ? 0 : c.count), 0);
  // With every creature left out the factor is a single creature's: the table names no number below one.
  const before = table.counts.find(within(Math.max(1, counted)))!.rung;
  const shift = table.partySizes.find(within(levels.length))?.shift ?? 0;
  const after = Math.min(table.factors.length - 1, Math.max(0, before + shift));
  const factor = table.factors[after];
  // Whole numbers first, so a factor such as 1.1 loses nothing on the way.
  const adjustedXp = Math.floor((rawXp * Math.round(factor * FACTOR_SCALE)) / FACTOR_SCALE);
  const forParty = (ofLevel: (level: number) => number) => levels.reduce((sum, level) => sum + ofLevel(level), 0);
  const thresholds = table.steps.map((name, i) => ({ name, xp: forParty((level) => table.thresholds[level - 1][i]) }));
  const index = thresholds.filter((t) => adjustedXp >= t.xp).length - 1;
  const { dayBudget } = table;
  const budget = dayBudget && forParty((level) => dayBudget[level - 1]);
  return {
    rawXp, counted, factor, rung: { before, after }, adjustedXp, thresholds,
    step: index < 0 ? null : { index, name: thresholds[index].name },
    perCharacter: splitXp(rawXp, levels.length),
    day: budget ? { budget, share: adjustedXp / budget } : null,
  };
}
