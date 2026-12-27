// Added for Mistwarden on 2026-12-27. Duplicated directory: see model.ts.
/**
 * Damage a creature deals back by itself, without a reaction, to who hit or damaged it: the modifiers of kind `reflect`
 * (model.ts), of a feature, an item or an effect on it. Pure: the server sees the blow land, checks the distance and whether
 * the holder can act, and deals or says them (services/combatEvents.ts, for an event, an area and a running effect or aura alike).
 * Damage dealt back is none of these, so it sets off nothing here in turn.
 */

import type { SourcedModifier } from './evaluate';
import { formulaValue } from './formula';
import type { DamageType, Modifier } from './model';

export type Reflect = Extract<Modifier, { kind: 'reflect' }>;
/** A blow as its reflections read it: damage after the defenses by type, and what the creature took of it in all. */
export interface Blow { parts: ReadonlyArray<{ amount: number; type?: DamageType | null }>; taken: number }

/** The reflections an attack's hit (`hit`, `melee`: a melee one) or other damage sets off, each with the name of its feature. */
export const reflectsOn = (mods: readonly SourcedModifier[], by: { hit: boolean; melee: boolean }): Array<{ name: string; back: Reflect }> =>
  mods.flatMap(({ source, modifier: m }) => (m.kind === 'reflect' && (m.on === 'damage' || by.hit) && (!m.melee || (by.hit && by.melee)) ? [{ name: source.name, back: m }] : []));

/** What one reflection deals for this blow, 0 for nothing. A share of the damage is rounded down (SRD 5.1); `min` never makes one of none taken. */
export function reflectedDamage({ on, types, amount, min }: Reflect, blow: Blow, sheet: unknown): number {
  const counted = types ? Math.min(blow.taken, blow.parts.reduce((sum, p) => sum + (p.type && types.includes(p.type) ? p.amount : 0), 0)) : blow.taken;
  if (counted <= 0 && (on === 'damage' || types || typeof amount === 'string')) return 0;
  const dealt = amount === 'same' ? counted : amount === 'half' ? Math.floor(counted / 2) : Math.floor(formulaValue(amount, sheet));
  return Math.max(min ?? 0, dealt);
}
