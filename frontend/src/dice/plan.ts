// Ported for Mistwarden on 2026-11-27 from the author's earlier mistwarden-vtt (apps/client/src/dice), same author.
// Roll plan: turns the server result into the dice that are thrown (throw.ts) and the face each ends on.
// No rendering, no dependencies.

/** One term of a server roll: only dice terms with `sides` and `results` are animated. */
export interface RollTerm {
  type: 'dice' | 'modifier';
  sides?: number;
  results?: number[];
}

import type { DieKind } from './geometry';

/** Rolls with more dice than this are not animated; the result then only appears in the log. */
export const MAX_ANIMATED_DICE = 20;
export interface PlannedDie {
  kind: DieKind;
  /** Label of each face. */
  labels: string[];
  /** Index of the face that ends up on top. */
  face: number;
}

const KINDS: readonly number[] = [4, 6, 8, 10, 12, 20];
const numbers = (n: number) =>
  Array.from({ length: n }, (_, i) => String(i + 1));
const TENS = Array.from({ length: 10 }, (_, i) => `${i}0`);
const ONES = Array.from({ length: 10 }, (_, i) => String(i));

/** Dice of a result: the d100 flies as a tens die and a ones die. */
function diceOf(terms: RollTerm[]): PlannedDie[] {
  const out: PlannedDie[] = [];
  for (const term of terms) {
    if (term.type !== 'dice' || !term.sides || !term.results) continue;
    for (const result of term.results) {
      if (term.sides === 100) {
        out.push(
          { kind: 10, labels: TENS, face: Math.floor((result % 100) / 10) },
          { kind: 10, labels: ONES, face: result % 10 },
        );
      } else if (KINDS.includes(term.sides)) {
        out.push({
          kind: term.sides as DieKind,
          labels: numbers(term.sides),
          face: result - 1,
        });
      }
    }
  }
  return out;
}

/** Small seeded random generator (mulberry32 over a string hash). */
export function seeded(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The dice of a roll, or null if nothing is animated (no matching dice or more than `MAX_ANIMATED_DICE`). */
export function planRoll(terms: RollTerm[]): PlannedDie[] | null {
  const dice = diceOf(terms);
  return dice.length === 0 || dice.length > MAX_ANIMATED_DICE ? null : dice;
}
