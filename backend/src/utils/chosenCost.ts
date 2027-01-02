// Added for Mistwarden on 2027-01-02.
/** What a use whose price is chosen does for that many points (rules/effects/model.ts ChosenCost). Pure; services/featureUse.ts carries it out. */

import type { ChosenCost, DiceFormula, Formula, Modifier, Trigger } from './rules/effects/model';

type Does = ChosenCost['does'];
type Number = Formula | DiceFormula;
const isDice = (n: Number | undefined): n is DiceFormula => typeof n === 'object' && 'sides' in n;
const plus = (n: Formula, more: number): Formula => (typeof n === 'number' ? n + more : { sum: [n, more] });

/** The numbers of a modifier that can grow: its dice, and its amount, which goes on in the direction it has. */
function grownModifier(m: Modifier, dice: number, amount: number): Modifier {
  if (m.kind !== 'bonus' && m.kind !== 'minusDice') return m;
  const more = { ...m, ...(m.dice && dice > 0 && { dice: { ...m.dice, count: plus(m.dice.count, dice) } }) };
  return more.kind === 'bonus' && more.amount !== undefined && amount > 0 ? { ...more, amount: plus(more.amount, typeof more.amount === 'number' && more.amount < 0 ? -amount : amount) } : more;
}

const numberOf = (does: Does): Number | undefined => ('heal' in does ? does.heal : 'tempHp' in does ? does.tempHp : 'damage' in does ? does.damage : undefined);

/** Whether what should grow is there: dice in it, or a plain number. */
export function grows(does: Does, each: ChosenCost['each']): boolean {
  const n = numberOf(does);
  const modifiers = 'modifiers' in does ? does.modifiers : [];
  const dice = isDice(n) || modifiers.some((m) => (m.kind === 'bonus' || m.kind === 'minusDice') && !!m.dice);
  const amount = (n !== undefined && !isDice(n)) || modifiers.some((m) => m.kind === 'bonus' && m.amount !== undefined);
  return (!each.dice || dice) && (!each.amount || amount);
}

/** What it does for `points`, as the trigger the moments carry out (services/moments.ts). */
export function forPoints({ does, each, least = 1, per = 1, save, duration }: ChosenCost, points: number): Omit<Trigger, 'on'> {
  const steps = Math.max(0, Math.floor((points - least) / per));
  const [dice, amount, rounds] = [(each.dice ?? 0) * steps, (each.amount ?? 0) * steps, (each.rounds ?? 0) * steps];
  const grown = (n: Number): Number => (isDice(n) ? { ...n, count: plus(n.count, dice) } : plus(n, amount));
  const action = 'modifiers' in does ? { modifiers: does.modifiers.map((m) => grownModifier(m, dice, amount)) }
    : 'heal' in does ? { heal: grown(does.heal) } : 'tempHp' in does ? { tempHp: grown(does.tempHp) } : { damage: grown(does.damage), type: does.type };
  return { action, ...(save && { save }), ...(duration && { duration: 'rounds' in duration ? { rounds: duration.rounds + rounds } : duration }) };
}
