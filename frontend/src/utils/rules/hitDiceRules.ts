// Added for Mistwarden on 2027-01-01.
/**
 * The optional rules of spending Hit Dice (rules/tableRules.ts `healersKitForHitDice`, `healingSurges`), pure over the
 * sheet. Duplicated file: backend and frontend, byte for byte (keepInStep.test.ts).
 */

import { gearLeft, spendGear, usedGearOf, type UseRow } from './itemUse';

export const NO_KIT = "Spending Hit Dice needs a use of a healer's kit, and there is none left in the inventory";

/** The sheet ready for a Hit Die: one use of its healer's kit taken, the first time since the last rest. `overrule` (the DM) goes on without one. */
export function treatForHitDie<T extends object>(sheet: T, required: boolean, overrule = false): { ok: true; sheet: T } | { ok: false; error: string } {
  const held = sheet as { inventory?: unknown; hitDiceTreated?: unknown };
  if (!required || held.hitDiceTreated === true) return { ok: true, sheet };
  const rows = Array.isArray(held.inventory) ? (held.inventory as UseRow[]) : [];
  const at = rows.findIndex((row) => usedGearOf(row) === 'healersKit' && gearLeft(row) > 0);
  const spent = at < 0 ? null : spendGear(rows, at);
  if (!spent?.ok) return overrule ? { ok: true, sheet } : { ok: false, error: NO_KIT };
  return { ok: true, sheet: { ...sheet, inventory: spent.inventory, hitDiceTreated: true } };
}

/** All the Hit Dice the sheet has, pool by pool: its recorded maximum, else the count its `total` starts with ("5d10"). */
export function hitDiceTotal(sheet: unknown): number {
  const pools = (sheet as { hitDice?: unknown } | null)?.hitDice;
  return (Array.isArray(pools) ? (pools as Array<{ maximum?: unknown; total?: unknown } | null>) : []).reduce((sum, pool) => {
    const written = typeof pool?.total === 'string' ? Number(/^\s*(\d+)/.exec(pool.total)?.[1] ?? 0) : 0;
    return sum + (typeof pool?.maximum === 'number' && Number.isInteger(pool.maximum) && pool.maximum >= 0 ? pool.maximum : written);
  }, 0);
}

/** The most Hit Dice one surge spends: half of all the sheet has, at least 1. */
export const surgeLimit = (total: number): number => Math.max(1, Math.floor(total / 2));

/** The Hit Dice a short rest gives back under healing surges: a quarter of all, at least 1. */
export const surgeShortRestDice = (total: number): number => (total > 0 ? Math.max(1, Math.floor(total / 4)) : 0);

/**
 * One more Hit Die of a surge in round `round`: `first` takes the action. A surge is spent in one turn and comes back with
 * a rest, so a die in a later round, or one past half of `total`, is against the rule.
 */
export function surgeDie(sheet: unknown, total: number, round: number): { first: boolean; problem?: string; surge: { dice: number; round: number } } {
  const held = (sheet as { healingSurge?: { dice?: unknown; round?: unknown } } | null)?.healingSurge;
  const dice = typeof held?.dice === 'number' ? held.dice : 0;
  const surge = { dice: dice + 1, round };
  if (dice === 0) return { first: true, surge };
  if (held?.round !== round) return { first: false, surge, problem: 'Hit Dice were already spent with an action: a short or long rest comes first' };
  return { first: false, surge, ...(dice >= surgeLimit(total) && { problem: 'No more than half the Hit Dice can be spent with one action' }) };
}
