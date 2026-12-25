// Added for Mistwarden on 2026-12-26.
/** A made-up encounter table for the tests: round numbers that stand in no book. */
import type { EncounterTableData } from '../../validators/encounter';

/** One character of any level up to 10 begins the steps at 10, 20, 30 and 40 XP, one above at ten times that. */
export const TEST_TABLE: EncounterTableData = {
  steps: ['Step A', 'Step B', 'Step C', 'Step D'],
  thresholds: Array.from({ length: 20 }, (_, i) => [10, 20, 30, 40].map((n) => (i < 10 ? n : n * 10))),
  // The first and the last rung are reached by a party's size alone.
  factors: [0.1, 1, 10, 100],
  counts: [{ from: 1, to: 1, rung: 1 }, { from: 2, to: null, rung: 2 }],
  partySizes: [{ from: 1, to: 1, shift: 1 }, { from: 5, to: 5, shift: -1 }, { from: 6, to: null, shift: -9 }],
  dayBudget: Array.from({ length: 20 }, (_, i) => (i < 10 ? 100 : 1000)),
};
