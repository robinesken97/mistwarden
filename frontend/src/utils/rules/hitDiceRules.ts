// Added for Mistwarden on 2027-01-01.
/**
 * The optional rules of spending Hit Dice (rules/tableRules.ts `healersKitForHitDice`, `hitDiceInFight`), pure over the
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

/** The most Hit Dice one action in a fight spends: half of all the sheet has, at least 1. */
export const fightDiceLimit = (total: number): number => Math.max(1, Math.floor(total / 2));

/** The Hit Dice a short rest gives back where they may be spent in a fight: a quarter of all, at least 1. */
export const fightShortRestDice = (total: number): number => (total > 0 ? Math.max(1, Math.floor(total / 4)) : 0);

/**
 * One more Hit Die spent with an action, on the turn `turn` (the fight's turn id, its own for every turn of every fight):
 * `first` takes the action. The dice are spent in one turn and that comes back with a rest, so a die on another turn, of
 * this fight or a later one, or one past half of `total`, is against the rule.
 */
export function fightHitDie(sheet: unknown, total: number, turn: string): { first: boolean; problem?: string; spent: { dice: number; turn: string } } {
  const held = (sheet as { hitDiceAction?: { dice?: unknown; turn?: unknown } } | null)?.hitDiceAction;
  const dice = typeof held?.dice === 'number' ? held.dice : 0;
  const spent = { dice: dice + 1, turn };
  if (dice === 0) return { first: true, spent };
  if (held?.turn !== turn) return { first: false, spent, problem: 'Hit Dice were already spent with an action: a short or long rest comes first' };
  return { first: false, spent, ...(dice >= fightDiceLimit(total) && { problem: 'No more than half the Hit Dice can be spent with one action' }) };
}
