// Added for Mistwarden on 2026-12-13. Duplicated directory: see model.ts.
/**
 * What temporary hit points an effect gives, as a number. Pure, on both
 * sides; the dice are rolled by the caller's `rollDie`, so a test can fix
 * them and the server can roll them as every other roll is made.
 *
 * A grant is rolled once and the same number goes to every target (Mantle of
 * Inspiration, a rallying speech). The formula reads the sheet it is given:
 * the source's, where the effect comes from a character ("your spellcasting
 * ability modifier"), else the target's. The rule that temporary hit points
 * never add together is rules/hitPoints.ts grantTemporaryHitPoints: a
 * creature keeps what it has or takes the new ones, the higher when the
 * table decides for it (services/effectTempHp.ts).
 */

import { MAX_TEMPORARY_HIT_POINTS } from '../hitPoints';
import { formulaValue } from './formula';
import type { DiceFormula, Effect, Formula } from './model';

/** The most dice one grant rolls, as a turn hook rolls them. */
const DICE_MAX = 100;

const isDice = (value: Formula | DiceFormula): value is DiceFormula => typeof value === 'object' && value !== null && 'sides' in value && 'count' in value;

/** What a formula or dice come to on this sheet, never below 0. */
export function tempHpValue(value: Formula | DiceFormula, data: unknown, rollDie: (sides: number) => number): number {
  if (!isDice(value)) return Math.max(0, formulaValue(value, data));
  const count = Math.max(0, Math.min(DICE_MAX, formulaValue(value.count, data)));
  let total = 0;
  for (let i = 0; i < count; i++) total += rollDie(value.sides);
  return total;
}

/** The temporary hit points an effect gives: its `tempHp` modifiers added up, held to what a creature may carry. 0 where it gives none. */
export function effectTempHp(effect: Effect, data: unknown, rollDie: (sides: number) => number): number {
  let total = 0;
  for (const m of effect.modifiers) {
    if (m.kind !== 'tempHp') continue;
    if (m.amount !== undefined) total += Math.max(0, formulaValue(m.amount, data));
    if (m.dice) total += tempHpValue(m.dice, data, rollDie);
  }
  return Math.min(MAX_TEMPORARY_HIT_POINTS, total);
}

/** Whether an effect gives temporary hit points when it is put on a creature. */
export const givesTempHp = (effect: Effect): boolean => effect.modifiers.some((m) => m.kind === 'tempHp');
