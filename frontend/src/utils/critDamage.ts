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

/** The roller whose attack was a critical hit, while their damage may still follow. */
let critBy: string | null = null;
/** The viewer's own last attack where it was a critical hit: what it was rolled as, and from which creature (attackPressed). */
let dice: { purpose: string; source: string | null } | null = null;
/** The creature whose attack die the viewer pressed last, until its roll arrives. */
let pressed: string | null = null;
let lastDamageCrit = false;
const listeners = new Set<() => void>();
const tell = () => { for (const listener of listeners) listener(); };
const set = (crit: boolean) => {
  if (crit === lastDamageCrit) return;
  lastDamageCrit = crit;
  tell();
};
const setDice = (next: typeof dice) => {
  if (next === dice) return;
  dice = next;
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
    critBy = crit ? roll.userId : null;
    // Only the viewer's own attacks say what their damage dice do.
    if (viewer !== null && roll.userId === viewer) {
      setDice(crit && roll.purpose ? { purpose: roll.purpose, source: pressed } : null);
      pressed = null;
    }
    set(false);
  } else if (kind === 'damage') {
    // A second damage roll of the same hit (a weapon's extra die) still follows the crit.
    set(critBy !== null && critBy === roll.userId);
  } else {
    critBy = null;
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
  critBy = null;
  setDice(null);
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

/** An attack die of the creature `source` is pressed: its roll, as it arrives, is that creature's. */
export function attackPressed(source: string, purpose: string): void {
  if (/ Attack( \([^()]*\))?$/.test(purpose)) pressed = source;
}

/**
 * A stat block's damage roll as it is rolled now: with its dice doubled while the viewer's last attack was a critical
 * hit of the same entry ("Bite Attack", then "Bite Damage") of the same creature, `source`. A save's damage is never
 * doubled. Ends at the viewer's next attack and as the Crit pill's pre-set does (endsCrit).
 */
export function useCriticalDamage(source: string): <T extends { expression: string; purpose: string; bySave?: true }>(roll: T) => T {
  const hit = useSyncExternalStore(subscribe, () => dice);
  // Rolled with advantage or disadvantage the attack says so after its name: "Bite Attack (Advantage)".
  const name = hit && hit.source === source ? hit.purpose.replace(/ \([^()]*\)$/, '') : null;
  return <T extends { expression: string; purpose: string; bySave?: true }>(roll: T): T => (
    name !== null && !roll.bySave && / Damage( \d+)?$/.test(roll.purpose) && roll.purpose.replace(/ Damage( \d+)?$/, ' Attack') === name
      ? { ...roll, expression: doubleDice(roll.expression) } : roll);
}
