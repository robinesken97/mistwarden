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
import type { DiceRollBreakdown } from '@/types';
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
let lastDamageCrit = false;
const listeners = new Set<() => void>();
const set = (crit: boolean) => {
  if (crit === lastDamageCrit) return;
  lastDamageCrit = crit;
  for (const listener of listeners) listener();
};

/** One roll as it arrives at the table, in order. */
export function noteRoll(roll: SeenRoll): void {
  const { kind } = rollKindLabel(roll);
  if (kind === 'attack') {
    critBy = critText(kind, roll.breakdown)?.face === 20 ? roll.userId : null;
    set(false);
  } else if (kind === 'damage') {
    // A second damage roll of the same hit (a weapon's extra die) still follows the crit.
    set(critBy !== null && critBy === roll.userId);
  } else {
    critBy = null;
    set(false);
  }
}

/** Forget it once the damage is applied, so the next hit is not pre-set too. */
export function clearLastDamageCrit(): void {
  critBy = null;
  set(false);
}

export function useLastDamageWasCrit(): boolean {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    () => lastDamageCrit,
  );
}
