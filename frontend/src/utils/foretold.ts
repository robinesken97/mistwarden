/**
 * Foretold rolls on a 5E sheet: a feature whose holder rolls d20s in advance
 * after a long rest (`foretold: { count }` on the feature, set by the owner)
 * and later replaces any d20 roll with one of them. The unused results are
 * the sheet's `foretoldRolls`. Pure functions over the sheet; the sheet saves
 * what they return through the normal character update, and the server
 * spends a value at the table (backend utils/foretold.ts).
 */

import type { FifthEditionCharacterData } from '@/types/game-systems/fifthEdition';
import { collectSheetFeatures, FORETOLD_MAX } from '@/utils/featureEntries';

/** A d20 test as the sheets build it, a single plain d20 first: `1d20`, `1d20+5`; advantage and disadvantage do not apply to a foretold d20. */
export const FORETOLD_D20 = /^1d20(?=$|[+-])/i;

const isD20 = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 20;

/** The unused foretold d20s the sheet holds. */
export const foretoldRolls = (sheet: Pick<FifthEditionCharacterData, 'foretoldRolls'>): number[] => (Array.isArray(sheet.foretoldRolls) ? sheet.foretoldRolls.filter(isD20) : []);

/** The first feature that foretells d20s, and how many; undefined where the owner has set none. */
export function foretoldFeature(sheet: unknown): { name: string; count: number } | undefined {
  const feature = collectSheetFeatures(sheet).find((f) => f.foretold);
  return feature?.foretold ? { name: feature.name, count: feature.foretold.count } : undefined;
}

/** The sheet holding exactly `values`; an empty list takes the field away. */
export function withForetoldRolls(sheet: FifthEditionCharacterData, values: number[]): FifthEditionCharacterData {
  const { foretoldRolls: _old, ...rest } = sheet;
  return values.length ? { ...rest, foretoldRolls: values.filter(isD20).slice(0, FORETOLD_MAX) } : rest;
}

/** The sheet with one `value` spent; throws when it holds none, so a value spent in another tab is not spent twice. */
export function spendForetold(sheet: FifthEditionCharacterData, value: number): FifthEditionCharacterData {
  const held = foretoldRolls(sheet);
  const at = held.indexOf(value);
  if (at === -1) throw new Error(`The sheet holds no foretold ${value} any more.`);
  return withForetoldRolls(sheet, held.filter((_, i) => i !== at));
}

/** "14, 3" or "14 3" as the list the player rolled by hand; a problem in words for anything else. */
export function parseForetoldInput(text: string): { values: number[] } | { problem: string } {
  const parts = text.split(/[\s,;]+/).filter(Boolean);
  const values = parts.map(Number);
  if (!parts.length) return { values: [] };
  if (parts.length > FORETOLD_MAX) return { problem: `At most ${FORETOLD_MAX} rolls.` };
  if (!values.every(isD20)) return { problem: 'Each roll is a whole number from 1 to 20.' };
  return { values };
}

/** A d20 test with its d20 given: `1d20+5` and 17 → `17+5`, for a sheet that rolls here with no table; null for a roll that is no plain d20 test. */
export function withForetoldD20(expression: string, value: number): string | null {
  return FORETOLD_D20.test(expression.trim()) ? expression.trim().replace(/^1d20/i, String(value)) : null;
}

/** The d20s a roll of `count` d20 gave, from its dice; null when it is not that many whole d20 results. */
export function foretoldFromRoll(breakdown: { rolls: Array<{ type: string; sides?: number; results?: number[] }> }, count: number): number[] | null {
  const dice = breakdown.rolls.filter((r) => r.type === 'dice' && r.sides === 20).flatMap((r) => r.results ?? []);
  return dice.length === count && dice.every(isD20) ? dice : null;
}

/** "2 foretold d20", for the line that tells the table they were rolled. */
export const foretoldRolled = (count: number) => `${count} foretold d20`;
