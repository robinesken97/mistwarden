// Added for Mistwarden on 2026-12-12. Duplicated directory: see model.ts.
/**
 * What the sheet's features do around a rest: the modifiers of kind `rest`
 * (model.ts RestHook), read the way every other modifier is, from the SRD
 * table, a listed feature's own effects or an instance mapping's copy.
 *
 * - `regain` is applied by `takeRest` (featureUses.ts) on a short rest;
 * - `slots` is the action behind `arcaneRecovery` and `recoverSlots` (sheetMechanics.ts);
 * - `heal` and `hitDie` are read where a Hit Die is spent: the dice a bard's
 *   Song of Rest adds for the party, and the least a die heals.
 */

import { collectModifiers } from './evaluate';
import { abilityKeyModifier, formulaValue } from './formula';
import { DICE_SIDES, type RestHook } from './model';

export type RestHookOf<K extends RestHook['do']> = Extract<RestHook, { do: K }>;

/** The sheet's rest hooks of one kind, each with the name of the feature it comes from. */
export function restHooks<K extends RestHook['do']>(sheet: unknown, kind: K): Array<{ name: string; hook: RestHookOf<K> }> {
  return collectModifiers({ sheet }).flatMap(({ source, modifier }) => (modifier.kind === 'rest' && modifier.hook?.do === kind ? [{ name: source.name, hook: modifier.hook as RestHookOf<K> }] : []));
}

/** The extra healing dice each creature that spends Hit Dice in a short rest gets from this sheet's features, once per creature, as expressions ("1d6"). A die the formula cannot make is left out. */
export function restHealDice(sheet: unknown): Array<{ name: string; expression: string }> {
  return restHooks(sheet, 'heal').flatMap(({ name, hook }) => {
    const count = formulaValue(hook.die.count, sheet);
    const sides = formulaValue(hook.die.sides, sheet);
    return count >= 1 && (DICE_SIDES as readonly number[]).includes(sides) ? [{ name, expression: `${count}d${sides}` }] : [];
  });
}

/** What a Hit Die heals: the roll's total, raised to the least the sheet's features give (twice the Constitution modifier, at least 2). */
export function hitDieHealing(sheet: unknown, total: number): number {
  const con = abilityKeyModifier(sheet, 'con');
  return restHooks(sheet, 'hitDie').reduce((healed, { hook }) => Math.max(healed, 2, hook.minCon * con), total);
}

/**
 * The extra die one creature gets for spending Hit Dice in a short rest, from the party's sheets:
 * the largest Song of Rest (or any `heal` rest hook) among them, the creature's own included, as
 * `{ from, name, count, sides }`. One die, not one per bard: the extra hit points do not add
 * together. Null where no sheet gives one.
 */
export function partyRestHealDie(party: ReadonlyArray<{ name: string; data: unknown }>): { from: string; name: string; count: number; sides: number } | null {
  let best: { from: string; name: string; count: number; sides: number } | null = null;
  for (const member of party) {
    for (const { name, expression } of restHealDice(member.data)) {
      const [count, sides] = expression.split('d').map(Number);
      if (!best || count * (sides + 1) > best.count * (best.sides + 1)) best = { from: member.name, name, count, sides };
    }
  }
  return best;
}
