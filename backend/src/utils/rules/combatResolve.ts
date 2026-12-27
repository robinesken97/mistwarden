// Added for Mistwarden on 2026-12-18.
/**
 * The rules a combat event is resolved by on the server (services/combatEvents.ts), as pure functions:
 * an attack roll against an Armor Class, a save against a DC, the damage a target takes after a save for
 * half and its defenses, and what 0 hit points means for it. SRD 5.1 sections per rule in the PR's rules table
 * ("Making an Attack", "Rolling 1 or 20", "Saving Throws", "Damage Resistance and Vulnerability",
 * "Dropping to 0 Hit Points", "Knocking a Creature Out", "Monsters and Death").
 */

import type { CombatOutcome, CombatReaction } from './effects/combatEvent';
import type { D20Pick } from './effects/reactions';
import type { DefenseLevel, HitPart, PartDefense } from './effects/res';
import { applyHitPointChange, type HitPoints } from './hitPoints';

/** An attack roll read off the dice: its total and its kept d20 (null where there was none). */
export interface AttackRoll { total: number; face: number | null }

/**
 * Hit or miss against `ac`. A natural 1 misses; a natural 20, or a d20 within the attacker's lower crit range
 * (`critMin`, rules/effects/attacks.ts critRangeOf), hits and is a critical hit, whatever the AC. Otherwise the total
 * against the AC; a hit is critical where the target's state makes it so (`autoCrit`: paralyzed or unconscious within
 * 5 feet). Without an AC the outcome is null: the GM's call.
 */
export function attackResult(roll: AttackRoll, ac: number | null, critMin = 20, autoCrit = false): { outcome: CombatOutcome | null; critical: boolean } {
  if (roll.face === 1) return { outcome: 'miss', critical: false };
  if (roll.face !== null && roll.face >= Math.min(20, Math.max(2, critMin))) return { outcome: 'hit', critical: true };
  if (ac === null || !Number.isFinite(ac)) return { outcome: null, critical: false };
  return roll.total >= ac ? { outcome: 'hit', critical: autoCrit } : { outcome: 'miss', critical: false };
}

/** A save's outcome: a condition that makes it fail or succeed decides (`auto`), else the total against the DC; null without one of them (the GM's call). */
export function saveResult(total: number | null, dc: number | null, auto: 'fail' | 'success' | null = null): CombatOutcome | null {
  if (auto) return auto;
  if (total === null || dc === null) return null;
  return total >= dc ? 'success' : 'fail';
}

/**
 * Half of a hit's damage, rounded down once over the whole (28 becomes 14), spread over its typed parts: each part
 * halved, and the odd points the parts' own rounding lost given back one by one from the first part.
 */
export function halveParts(parts: readonly HitPart[]): HitPart[] {
  const total = parts.reduce((sum, p) => sum + p.amount, 0);
  const halved = parts.map((p) => ({ ...p, amount: Math.floor(p.amount / 2) }));
  let left = Math.floor(total / 2) - halved.reduce((sum, p) => sum + p.amount, 0);
  for (const p of halved) {
    if (left <= 0) break;
    const room = parts[halved.indexOf(p)].amount - p.amount;
    const give = Math.min(room, left);
    p.amount += give;
    left -= give;
  }
  return halved;
}

/** A hit's damage less `by` points (Deflect Missiles), taken from its typed parts in their order, never below 0: before the defenses, as every other change. */
export function reduceParts(parts: readonly HitPart[], by: number): HitPart[] {
  let left = Math.max(0, by);
  return parts.map((p) => {
    const taken = Math.min(p.amount, left);
    left -= taken;
    return { ...p, amount: p.amount - taken };
  });
}

/** A hit's damage after the reactions taken to it (rules/effects/combatEvent.ts CombatReaction `damage`). */
export const partsAfterReactions = (parts: readonly HitPart[], reactions: readonly CombatReaction[] | undefined): HitPart[] =>
  (reactions ?? []).reduce<HitPart[]>((left, r) => {
    if (r.damage === 'none') return left.map((p) => ({ ...p, amount: 0 }));
    if (!r.damage) return left;
    // Those of the types it is about, each back in its place.
    const about = (p: HitPart) => !r.types || (!!p.type && r.types.includes(p.type));
    const changed = r.damage === 'half' ? halveParts(left.filter(about)) : reduceParts(left.filter(about), r.reduced ?? 0);
    return left.map((p) => (about(p) ? changed.shift()! : p));
  }, [...parts]);

/** An attack roll with one more d20, the higher or the lower of which counts in place of its own; the roll as it was where it had no d20. */
export function withExtraD20(roll: AttackRoll, extra: number, pick: D20Pick): AttackRoll {
  if (roll.face === null) return { total: roll.total, face: null };
  const face = pick === 'higher' ? Math.max(roll.face, extra) : Math.min(roll.face, extra);
  return { total: roll.total - roll.face + face, face };
}

/** An attack roll with its d20 rolled again: `extra` stands in its place, beside the die that did not count where it had two (`breakdown`, its first roll's). */
export function withRerolledD20(roll: AttackRoll, extra: number, breakdown: (Parameters<typeof d20Mode>[0] & Parameters<typeof keptD20>[0])): AttackRoll {
  const mode = d20Mode(breakdown);
  const dice: readonly number[] = (breakdown as Parameters<typeof keptD20>[0])?.rolls?.find((r) => r.type === 'dice' && r.sides === 20)?.results ?? [];
  // A face changed since (an extra d20) says nothing of the two first dice.
  const others = mode && keptD20(breakdown) === roll.face ? dice.filter((_, i) => i !== dice.indexOf(roll.face!)) : [];
  const face = mode === 'disadvantage' ? Math.min(extra, ...others) : Math.max(extra, ...others);
  return roll.face === null ? { total: roll.total, face: null } : { total: roll.total - roll.face + face, face };
}

/**
 * An attack's d20 with the advantage and the disadvantage the server found besides, counted once each with what stands in it:
 * both cancel, and the d20 is `settled`, as nothing more changes it (SRD 5.1). One already settled, or with no d20, stands.
 */
export function withModes<R extends { expression: string; settled?: true }>(roll: R, { adv, dis }: { adv: boolean; dis: boolean }): R {
  const [, d20, rest] = /^\s*(1d20|2d20k[hl]1)(?!\w)(.*)$/i.exec(roll.expression) ?? [];
  if (!d20 || roll.settled || !(adv || dis)) return roll;
  const [high, low] = [adv || /kh/i.test(d20), dis || /kl/i.test(d20)];
  return { ...roll, expression: `${high && low ? '1d20' : high ? '2d20kh1' : '2d20kl1'}${rest}`, ...(high && low && { settled: true as const }) };
}

/** An attack's d20 with disadvantage put on it after everything else (Protection): advantage and disadvantage cancel (SRD 5.1), and a `cancelled` d20, one that had both, stays plain. */
export function withDisadvantage(expression: string, cancelled: boolean): string {
  const [, d20, rest] = /^\s*(1d20|2d20k[hl]1)(?!\w)(.*)$/i.exec(expression) ?? [];
  if (!d20 || /kl/i.test(d20) || (cancelled && !/kh/i.test(d20))) return expression;
  return `${/kh/i.test(d20) ? '1d20' : '2d20kl1'}${rest}`;
}

/**
 * An attack's expression with the dice effects on the attacker add ("1d4", "-1d4": evaluate.ts rollDiceTerms) after it. A die
 * the asker's client put in itself is taken out first, so that each counts once.
 */
export function withEffectDice(expression: string, dice: readonly string[]): string {
  const own = dice.reduce((rest, die) => {
    const [, minus, count, sides] = /^(-?)(\d+)d(\d+)$/.exec(die) ?? [];
    return sides ? rest.replace(new RegExp(`\\s*${minus ? '-' : '\\+'}\\s*${count === '1' ? '1?' : count}d${sides}(?=\\s*(?:[+-]|$))`, 'i'), '') : rest;
  }, expression);
  return own + dice.map((die) => (die.startsWith('-') ? die : `+${die}`)).join('');
}

/**
 * The damage a target takes before its defenses, by its outcome: all of it on a hit or a failed save, none on a miss,
 * half, none or all on a passed save (`onSuccess`), all where the outcome is the GM's call (null: proposed, never applied
 * alone). Half comes first; the defenses act on what is left (SRD: resistance after every other modifier).
 * `evasion` (SRD 5.1, rogue and monk 7): where a success would halve, it takes nothing on one and half on a failure.
 */
export function damageForOutcome(parts: readonly HitPart[], outcome: CombatOutcome | null, onSuccess: 'half' | 'none' | 'full', evasion = false): { parts: HitPart[]; half: boolean } | null {
  if (outcome === 'miss') return null;
  if (evasion && onSuccess === 'half' && outcome !== null) return outcome === 'fail' ? { parts: halveParts(parts), half: true } : null;
  if (outcome === 'success' && onSuccess !== 'full') return onSuccess === 'half' ? { parts: halveParts(parts), half: true } : null;
  return { parts: parts.map((p) => ({ ...p })), half: false };
}

/** Each defense that changed a hit, once, in the order met. */
export function defenseLevels(parts: readonly PartDefense[]): Array<DefenseLevel | 'both'> {
  return [...new Set(parts.flatMap((p) => (p.level ? [p.level] : [])))];
}

/** Whose rules hold at 0 hit points: a player's character makes death saves; a creature dies, unless the GM marked it to make them. */
export type ZeroRule = 'character' | 'monster';

/**
 * What 0 hit points means for a target that was above it: `down` (unconscious, death saves) for a player's character, a
 * creature the GM marked to make death saves, or one a melee hit knocked out; `killed` for any other creature. Null where
 * it did not drop to 0. Instant death (the table's `instantDeath` rule) is known once the damage lands (handlers/characters.ts).
 */
export function zeroConsequence(before: HitPoints | null, amount: number, rule: ZeroRule, knockOut = false): 'down' | 'killed' | null {
  if (!before || before.current <= 0 || amount <= 0) return null;
  const after = applyHitPointChange(before, -amount);
  if (after.current > 0) return null;
  return rule === 'character' || knockOut ? 'down' : 'killed';
}

/** Advantage or disadvantage: a roll whose d20 term is 2d20 (3d20 with a feature's third die) keeping the highest (or dropping the lowest) or the other way round (the log's mode arrow); null for every other roll. */
export function d20Mode(breakdown: { rolls?: ReadonlyArray<{ type?: string; sides?: number; count?: number; modifier?: string; modifierCount?: number }> } | null | undefined): 'advantage' | 'disadvantage' | null {
  const d20 = breakdown?.rolls?.find((r) => r.type === 'dice' && r.sides === 20);
  if ((d20?.count !== 2 && d20?.count !== 3) || d20.modifierCount !== 1) return null;
  return d20.modifier === 'kh' || d20.modifier === 'dl' ? 'advantage' : d20.modifier === 'kl' || d20.modifier === 'dh' ? 'disadvantage' : null;
}

/** The kept d20 of a roll's breakdown (utils/dice-parser.ts RollResult): the first d20 term's kept die, null where the roll had none. */
export function keptD20(breakdown: { rolls?: ReadonlyArray<{ type?: string; sides?: number; kept?: number[]; results?: number[] }> } | null | undefined): number | null {
  const d20 = breakdown?.rolls?.find((r) => r.type === 'dice' && r.sides === 20);
  const face = d20?.kept?.[0] ?? d20?.results?.[0];
  return typeof face === 'number' ? face : null;
}
