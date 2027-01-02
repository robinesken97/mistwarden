// Added for Mistwarden on 2026-12-14. Duplicated directory: see model.ts.
/**
 * A spell's effect as cast with a slot (model.ts SpellUpcast): the dice and
 * amounts a higher slot adds, the longer duration, and the slot level kept on
 * the instance (`spellLevel`) for Dispel Magic (dispel.ts). Pure.
 */

import type { DiceFormula, Effect, Formula, Modifier } from './model';

/** How many steps of `every` slot levels a slot is above the spell's own level: 0 at or below it. */
export function upcastSteps(upcast: Effect['upcast'], slotLevel: number): number {
  if (!upcast || !Number.isFinite(slotLevel) || slotLevel <= upcast.base) return 0;
  return Math.floor((Math.min(9, Math.floor(slotLevel)) - upcast.base) / Math.max(1, upcast.every ?? 1));
}

/** A count plus `more`: a number stays a number, a formula becomes a sum. */
const plus = (count: Formula, more: number): Formula => (more === 0 ? count : typeof count === 'number' ? count + more : { sum: [count, more] });
const moreDice = (dice: DiceFormula, more: number): DiceFormula => ({ ...dice, count: plus(dice.count, more) });

function scaled(m: Modifier, dice: number, amount: number): Modifier {
  if (m.kind === 'rider' && m.rider.dice && dice) return { ...m, rider: { ...m.rider, dice: { ...m.rider.dice, count: typeof m.rider.dice.count === 'number' ? m.rider.dice.count + dice : m.rider.dice.count } } };
  if (m.kind === 'attack' && dice) return { ...m, attack: { ...m.attack, die: { ...m.attack.die, count: plus(m.attack.die.count, dice) } } };
  if (m.kind === 'tempHp') return { ...m, ...(m.dice && dice && { dice: moreDice(m.dice, dice) }), ...(m.amount !== undefined && amount && { amount: plus(m.amount, amount) }) };
  if (m.kind === 'bonus' && m.target === 'hpMax' && m.amount !== undefined && amount) return { ...m, amount: plus(m.amount, amount) };
  return m;
}

/**
 * The effect as cast with a slot of `slotLevel`: a copy, scaled by its
 * `upcast` (none: as it is), with `spellLevel` set to the slot (never below
 * the spell's own level). Without a slot level, the copy alone.
 */
export function castSpellEffect(effect: Effect, slotLevel?: number): Effect {
  const copy = JSON.parse(JSON.stringify(effect)) as Effect;
  if (slotLevel === undefined || !Number.isFinite(slotLevel)) return copy;
  const level = Math.max(copy.upcast?.base ?? 0, Math.min(9, Math.floor(slotLevel)));
  if (level > 0) copy.spellLevel = level;
  const up = copy.upcast;
  if (!up) return copy;
  const steps = upcastSteps(up, level);
  copy.modifiers = copy.modifiers.map((m) => scaled(m, steps * (up.dice ?? 0), steps * (up.amount ?? 0)));
  const longer = (up.rounds ?? []).filter((r) => level >= r.from).sort((a, b) => b.from - a.from)[0];
  if (longer) copy.duration = { rounds: longer.rounds };
  if (up.endless !== undefined && level >= up.endless) copy.duration = { until: 'manual' };
  return copy;
}
