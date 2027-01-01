// Added for Mistwarden on 2026-12-12.
/**
 * Whether the newest damage roll at the table followed a critical hit: an
 * attack whose kept d20 was a natural 20, then damage by the same roller with
 * nothing else rolled in between. The damage controls (the sheet's hit point
 * panel, the roster) pre-set their Crit pill from it, which counts at 0 hit
 * points as two death save failures. Only a pre-set: the pill can be turned
 * off, and a crit the log cannot see (dice at the table) turned on.
 */

import { useSyncExternalStore } from 'react';
import type { CombatState, DiceRollBreakdown, Token } from '@/types';
import { useGameStore } from '@/stores/gameStore';
import { critText, rollKindLabel } from './rollKinds';

interface SeenRoll {
  userId: string | null;
  kind?: string | null;
  label?: string | null;
  purpose?: string | null;
  breakdown?: DiceRollBreakdown;
}

/** The roller whose attack was a critical hit, while their damage may still follow, and what that attack was rolled as. */
let critBy: string | null = null;
let critPurpose: string | null = null;
let lastDamageCrit = false;
const listeners = new Set<() => void>();
const tell = () => { for (const listener of listeners) listener(); };
const set = (crit: boolean) => {
  if (crit === lastDamageCrit) return;
  lastDamageCrit = crit;
  tell();
};
/** The attack that was a critical hit, or none. */
const attacked = (by: string | null, purpose: string | null) => {
  if (by === critBy && purpose === critPurpose) return;
  [critBy, critPurpose] = [by, purpose];
  tell();
};
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** One roll as it arrives at the table, in order. */
export function noteRoll(roll: SeenRoll): void {
  const { kind } = rollKindLabel(roll);
  if (kind === 'attack') {
    // A die rolled beside an attack (a feature's die added to it or taken off it) is no attack: the one before it still decides the crit.
    if (roll.breakdown && !roll.breakdown.rolls.some((r) => r.type === 'dice' && r.sides === 20)) return;
    const crit = critText(kind, roll.breakdown)?.face === 20;
    attacked(crit ? roll.userId : null, crit ? roll.purpose ?? null : null);
    set(false);
  } else if (kind === 'damage') {
    // A second damage roll of the same hit (a weapon's extra die) still follows the crit.
    set(critBy !== null && critBy === roll.userId);
  } else {
    attacked(null, null);
    set(false);
  }
}

/**
 * Whether, between two states of the table, a token's hit points changed or
 * the turn moved on: either ends a crit's pre-set (the GM rolls for every
 * creature, so a later hit by another of them must not count as this crit).
 */
export function endsCrit(
  before: { combat: Pick<CombatState, 'currentTokenId' | 'round'>; tokens: Record<string, Pick<Token, 'hp'>> },
  after: { combat: Pick<CombatState, 'currentTokenId' | 'round'>; tokens: Record<string, Pick<Token, 'hp'>> },
): boolean {
  if (before.combat.currentTokenId !== after.combat.currentTokenId || before.combat.round !== after.combat.round) return true;
  if (before.tokens === after.tokens) return false;
  const hp = (t?: Pick<Token, 'hp'>) => (t?.hp ? `${t.hp.current}/${t.hp.temp ?? 0}` : '');
  return Object.keys(after.tokens).some((id) => id in before.tokens && hp(before.tokens[id]) !== hp(after.tokens[id]));
}

/** Ends the pre-set whenever a token's hit points change or the turn moves on (endsCrit); answers the unsubscribe. */
export function watchCritEnd(): () => void {
  return useGameStore.subscribe((state, before) => { if (endsCrit(before, state)) clearLastDamageCrit(); });
}

/** Forget it once hit points change or the turn moves on, so the next hit is not pre-set too. */
export function clearLastDamageCrit(): void {
  attacked(null, null);
  set(false);
}

export function useLastDamageWasCrit(): boolean {
  return useSyncExternalStore(subscribe, () => lastDamageCrit);
}

/** The dice of an expression rolled twice, its flat numbers once (SRD 5.1, "Critical Hits"). */
export const doubleDice = (expression: string): string => expression.replace(/(\d*)d(\d+)/gi, (_, count: string, sides: string) => `${2 * Number(count || 1)}d${sides}`);

/** Who reads this page (contexts/CampaignContext): only their own critical hit doubles their dice. */
let viewer: string | null = null;
export function setCritViewer(userId: string | null): void {
  viewer = userId;
}

/**
 * A stat block's damage roll as it is rolled now: with its dice doubled while the viewer's last attack was a critical
 * hit of the same entry ("Bite Attack", then "Bite Damage"). Ends as the Crit pill's pre-set does (endsCrit).
 */
export function useCriticalDamage(): <T extends { expression: string; purpose: string }>(roll: T) => T {
  const attack = useSyncExternalStore(subscribe, () => (critBy !== null && critBy === viewer ? critPurpose : null));
  // Rolled with advantage or disadvantage the attack says so after its name: "Bite Attack (Advantage)".
  const name = attack?.replace(/ \([^()]*\)$/, '') ?? null;
  return <T extends { expression: string; purpose: string }>(roll: T): T => (
    name !== null && / Damage( \d+)?$/.test(roll.purpose) && roll.purpose.replace(/ Damage( \d+)?$/, ' Attack') === name
      ? { ...roll, expression: doubleDice(roll.expression) } : roll);
}
