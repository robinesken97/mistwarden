// Added for Mistwarden on 2026-12-25. Duplicated directory: see model.ts.
/**
 * Bonus action attacks, shoves and grapples that something their holder did this turn opens, as data: the modifiers of
 * kind `bonusAttack`. Pure: the server records what happened and pays (services/turnCosts.ts, services/turnEvents.ts).
 *
 * - `on`: what opens it. `meleeCritOrZero`: a critical hit with a melee weapon, or a creature reduced to 0 hit points with
 *   one; `attackAction`: an attack made with the Attack action; `hit`: such an attack that hit; `dash`: the Dash action,
 *   taken with the action; `cast`: a spell cast with the action, `cantrip`: such a cantrip, never one from an item; `spend`:
 *   points of `from` (Ki) spent as part of the action.
 * - `list`, after `cast` and `cantrip` only: a spell of that class's list.
 * - `with`: the weapon that opens it, any one of these; without it any weapon.
 * - `unlock`: what it opens. An attack `with` one of these weapons, or without it any melee weapon attack (SRD 5.1: an
 *   unarmed strike makes one too), with `dice` in place of the weapon's own damage dice and `type` of its damage type; a shove; a grapple.
 * - `straight`, after `dash` only: what at least STRAIGHT_FT walked in one straight line just before it adds: a number to
 *   the attack's damage, or a shove that pushes 10 feet instead of 5.
 *
 * `bonusAction` names what its holder may do as a bonus action, at no other cost: standard actions, and a Sleight of Hand check
 * or thieves' tools on a lock or a trap (Fast Hands).
 */

import { sameWeaponKind } from './attacks';
import type { SourcedModifier } from './evaluate';
import type { DamageType } from './model';

export const BONUS_EVENTS = ['meleeCritOrZero', 'attackAction', 'hit', 'dash', 'cast', 'cantrip', 'spend'] as const;
export type BonusEvent = (typeof BONUS_EVENTS)[number];
/** What gives a bonus attack: two-weapon fighting, or a feature; `unlocked`: one that something done this turn opened. */
export const BONUS_ATTACKS = ['offHand', 'martialArts', 'flurry', 'frenzy', 'feature', 'unlocked'] as const;
export type BonusAttackBy = (typeof BONUS_ATTACKS)[number];
export const BONUS_ACTION_MOVES = [
  'dash', 'disengage', 'hide', 'useObject', 'sleightOfHand', 'thievesTools',
  // A kind of spell with a casting time of 1 action (castingOptions.ts bonusCastFeature): the cantrips, or a school's spells.
  'castCantrip', 'castAbjuration', 'castConjuration', 'castDivination', 'castEnchantment', 'castEvocation', 'castIllusion', 'castNecromancy', 'castTransmutation',
] as const;
export type BonusActionMove = (typeof BONUS_ACTION_MOVES)[number];
/** SRD 5.1's weapon properties a match can ask for. */
export const WEAPON_PROPERTIES = ['ammunition', 'finesse', 'heavy', 'light', 'loading', 'reach', 'special', 'thrown', 'two-handed', 'versatile'] as const;
export type WeaponProperty = (typeof WEAPON_PROPERTIES)[number];
export const STRAIGHT_FT = 10;

/**
 * A weapon, by everything given: `kind` an unarmed strike or an improvised weapon (without it a weapon, so no unarmed
 * strike), `names` one of these kinds, `properties` all of these, `hands: 1` held in one hand, `melee` a melee attack.
 */
export interface WeaponMatch { kind?: 'unarmed' | 'improvised'; names?: string[]; properties?: Array<(typeof WEAPON_PROPERTIES)[number]>; hands?: 1; melee?: true }
export type BonusUnlock =
  | { do: 'attack'; with?: WeaponMatch[]; dice?: { count: number; sides: number }; type?: DamageType; straight?: { damage: number } }
  | { do: 'shove'; straight?: { push: 10 } }
  | { do: 'grapple' };
export interface BonusAttackHook { on: BonusEvent; with?: WeaponMatch[]; list?: string; from?: string; unlock: BonusUnlock }

/** What an attack is made with, as the server reads its request. */
export interface AttackFacts { name: string; properties: readonly string[]; melee: boolean; unarmed: boolean; improvised: boolean; twoHanded: boolean }

const fits = (attack: AttackFacts, match: WeaponMatch): boolean =>
  (match.kind === 'improvised' ? attack.improvised : attack.unarmed === (match.kind === 'unarmed'))
  && (!match.names || match.names.some((name) => sameWeaponKind(name, attack.name)))
  && (match.properties ?? []).every((p) => attack.properties.some((own) => own.trim().toLowerCase().startsWith(p)))
  && (!match.hands || !attack.twoHanded)
  && (!match.melee || attack.melee);

/** Whether `attack` can open the hook, by its weapon alone. */
export const opensBonus = (hook: BonusAttackHook, attack: AttackFacts): boolean =>
  ['meleeCritOrZero', 'attackAction', 'hit'].includes(hook.on)
  && (hook.on !== 'meleeCritOrZero' || (attack.melee && !attack.unarmed))
  && (!hook.with || hook.with.some((match) => fits(attack, match)));

/** With what the opened attack is made: any weapon after a cast or points spent ("one weapon attack") where the hook names none; undefined: a melee attack. */
export const unlockedWith = (on: BonusEvent, unlock: BonusUnlock): WeaponMatch[] | undefined =>
  unlock.do !== 'attack' ? undefined : unlock.with ?? (['cast', 'cantrip', 'spend'].includes(on) ? [{}, { kind: 'unarmed' }] : undefined);

/** Whether `attack` is the one the hook opened. */
export const isUnlockedAttack = (unlock: BonusUnlock, attack: AttackFacts): boolean =>
  unlock.do === 'attack' && (unlock.with ? unlock.with.some((match) => fits(attack, match)) : attack.melee);

/** The hooks a creature has, each with the feature it comes from. */
export const bonusHooks = (mods: readonly SourcedModifier[]): Array<{ feature: string; hook: BonusAttackHook }> =>
  mods.flatMap(({ source, modifier }) => (modifier.kind === 'bonusAttack' ? [{ feature: source.name, hook: modifier.hook }] : []));

/** What a creature may do as a bonus action, each with the feature it comes from. */
export const bonusActionMoves = (mods: readonly SourcedModifier[]): Array<{ feature: string; does: BonusActionMove[] }> =>
  mods.flatMap(({ source, modifier }) => (modifier.kind === 'bonusAction' ? [{ feature: source.name, does: modifier.does }] : []));

/**
 * An attack's damage with the dice and the type its hook names in place of the weapon's own, and what the straight walk adds. Both are
 * the weapon's part (the first of `parts`, whose expressions follow one another in the whole).
 */
export function unlockedDamage<T extends { expression: string; parts?: Array<{ expression: string; type: DamageType | null }> }>(roll: T, { dice, type, damage }: { dice?: { count: number; sides: number }; type?: DamageType; damage?: number }): T {
  const change = (expression: string) => {
    const rolled = dice ? expression.replace(/^\s*(?:\d*d\d+|\d+)/i, `${dice.count}d${dice.sides}`) : expression;
    return damage ? `${rolled}+${damage}` : rolled;
  };
  const [own, ...rest] = roll.parts ?? [];
  if (!own) {
    const expression = change(roll.expression);
    return { ...roll, expression, ...(type && { parts: [{ expression, type }] }) };
  }
  const parts = [{ ...own, expression: change(own.expression), ...(type && { type }) }, ...rest];
  const after = roll.expression.startsWith(own.expression) ? roll.expression.slice(own.expression.length) : rest.map((p) => `+${p.expression}`).join('');
  return { ...roll, expression: parts[0].expression + after, parts };
}
