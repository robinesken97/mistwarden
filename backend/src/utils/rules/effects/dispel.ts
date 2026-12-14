// Added for Mistwarden on 2026-12-14. Duplicated directory: see model.ts.
/**
 * Dispel Magic (SRD 5.1) on one spell effect: a spell of 3rd level or lower
 * ends; a higher one needs an ability check with the caster's spellcasting
 * ability, DC 10 + its level. Cast with a higher slot, the spell ends outright
 * where its level is at most the slot's. Pure: the server rolls the check
 * (services/effectDispel.ts).
 */

import type { Effect } from './model';

/** The spell slot Dispel Magic is cast with at least. */
export const DISPEL_MAGIC_LEVEL = 3;

/** What ending an effect with Dispel Magic takes: nothing more, a check, or it cannot be dispelled. */
export type DispelNeed =
  | { ends: true }
  | { check: { dc: number } }
  | { refused: string };

/**
 * What Dispel Magic cast with `slotLevel` (3rd to 9th) needs to end `effect`:
 * only a spell's effect; its level is the instance's `spellLevel`, else
 * `levelGiven` (the caster names it); unknown, it is refused.
 */
export function dispelNeed(effect: Pick<Effect, 'source' | 'spellLevel'>, slotLevel: number, levelGiven?: number): DispelNeed {
  if (effect.source.kind !== 'spell') return { refused: 'Dispel Magic ends spells only' };
  if (!Number.isInteger(slotLevel) || slotLevel < DISPEL_MAGIC_LEVEL || slotLevel > 9) return { refused: 'Dispel Magic is cast with a slot of 3rd to 9th level' };
  const level = effect.spellLevel ?? levelGiven;
  if (level === undefined || !Number.isInteger(level) || level < 0 || level > 9) return { refused: 'Name the level the spell was cast at' };
  return level <= slotLevel ? { ends: true } : { check: { dc: 10 + level } };
}
