// Added for Mistwarden on 2026-12-14. Duplicated directory: see model.ts.
/**
 * What the sheet's features do when its holder reduces a creature to 0 hit
 * points: the modifiers of kind `kill` (model.ts KillHook), read the way every
 * other modifier is, from the SRD table, a listed feature's own effects or an
 * instance mapping's copy. Pure: the server sees the kill, applies and says
 * them (services/featureKill.ts).
 *
 * - `killTempHp` is Dark One's Blessing: temporary hit points, only where the creature was hostile.
 */

import { collectModifiers } from './evaluate';
import { formulaValue } from './formula';
import type { KillHook } from './model';
import { MAX_TEMPORARY_HIT_POINTS } from '../hitPoints';

/** The sheet's kill hooks, each with the name of the feature it comes from. */
export function killHooks(sheet: unknown): Array<{ name: string; hook: KillHook }> {
  return collectModifiers({ sheet }).flatMap(({ source, modifier }) => (modifier.kind === 'kill' ? [{ name: source.name, hook: modifier.hook }] : []));
}

/**
 * The temporary hit points each of the sheet's kill hooks gives for this kill, by feature: a hostile-only hook
 * gives nothing where the creature was not hostile. Each at least its `min`, at most what a creature may carry.
 */
export function killTempHp(sheet: unknown, kill: { hostile: boolean }): Array<{ name: string; amount: number }> {
  return killHooks(sheet).flatMap(({ name, hook }) => {
    if (hook.do !== 'tempHp' || (hook.hostile && !kill.hostile)) return [];
    const amount = Math.min(MAX_TEMPORARY_HIT_POINTS, Math.max(hook.min ?? 0, Math.floor(formulaValue(hook.amount, sheet))));
    return amount > 0 ? [{ name, amount }] : [];
  });
}
