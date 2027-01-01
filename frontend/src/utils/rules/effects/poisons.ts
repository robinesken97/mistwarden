// Added for Mistwarden on 2027-01-01.
/**
 * Injury poisons (SRD 5.1, Poisons): what one does to a creature hit with the weapon or the ammunition it is put on, as the
 * trigger of an effect (model.ts Trigger `coats`). The SRD's are built in by their names; an item of the library has its own as an
 * effect (the item editor's "Poison for a weapon"), which an import reads off its text (backend utils/poisonText.ts).
 * itemUse.ts poisonOf finds which, coatEffect puts it on.
 *
 * The SRD says an injury poison "remains potent until delivered through a wound or washed off", so its coat is gone with the
 * first hit, where basic poison dries after a minute and counts for each hit until then. For ammunition the SRD names a number of
 * pieces for basic poison alone (three): a dose of another coats one.
 */

import { GEAR_VIALS } from '../gearRules';
import type { DiceFormula, Effect, EffectCondition, Trigger } from './model';

export interface PoisonParts {
  dc: number;
  /** Poison damage on a failed save, with `half` half as much on a successful one. */
  damage?: { count: number; sides: number; half?: boolean };
  conditions?: readonly EffectCondition[];
  /** How long the conditions last; left out, until the DM ends them. */
  rounds?: number;
  /** The creature saves again at the end of each of its turns. */
  again?: boolean;
  failedBy5?: EffectCondition;
  /** How long it stays on the weapon; left out, until a hit delivers it. */
  minutes?: number;
  pieces?: number;
}

/** A poison as an item's effect holds it. One without damage and conditions asks for its save alone, and the DM says the rest. */
export function poisonEffect(name: string, { dc, damage, conditions = [], rounds, again, failedBy5, minutes, pieces = 1 }: PoisonParts): Effect {
  const gives = conditions.map((condition) => ({ kind: 'condition' as const, condition }));
  const action: Trigger['action'] = damage ? { damage: { count: damage.count, sides: damage.sides as DiceFormula['sides'] }, type: 'poison' }
    : gives.length > 0 ? { modifiers: gives } : { prompt: 'The DM says what a failed save does.' };
  return {
    name, source: { kind: 'item', name }, modifiers: [],
    trigger: {
      on: 'hit', save: { ability: 'con', dc, ...(damage?.half && { half: true as const }) }, action,
      ...(damage && gives.length > 0 && { also: gives }),
      ...(gives.length > 0 && rounds !== undefined && { duration: { rounds } }),
      ...(gives.length > 0 && again && { hooks: [{ at: 'turnEnd' as const, of: 'target' as const, action: { save: { ability: 'con' as const, dc }, onSuccess: 'end' as const } }] }),
      ...(gives.length > 0 && failedBy5 && { failedBy5 }),
      coats: { ...(minutes !== undefined && { minutes }), pieces },
    },
  };
}

const basic = GEAR_VIALS.basicPoison;
const [basicCount, basicSides] = basic.damage.dice.split('d').map(Number);
const SRD_INJURY: ReadonlyArray<[string, PoisonParts]> = [
  ['Basic Poison', { dc: basic.save.dc, damage: { count: basicCount, sides: basicSides }, minutes: basic.minutes, pieces: basic.ammunition }],
  ['Drow Poison', { dc: 13, conditions: ['poisoned'], rounds: 600, failedBy5: 'unconscious' }],
  ['Purple Worm Poison', { dc: 19, damage: { count: 12, sides: 6, half: true } }],
  ['Serpent Venom', { dc: 11, damage: { count: 3, sides: 6, half: true } }],
  ['Wyvern Poison', { dc: 15, damage: { count: 7, sides: 6, half: true } }],
];
/** By the mapping key of the item's name (srdFeatures.ts). */
export const SRD_POISONS: Readonly<Record<string, { effects: Effect[] }>> =
  Object.fromEntries(SRD_INJURY.map(([name, parts]) => [`item:*:${name.toLowerCase()}`, { effects: [poisonEffect(name, parts)] }]));
