// Added for Mistwarden on 2026-12-23.
/** What the two logs share of the dice log's own state: how a roll is known, and what the closed eye hides. */

import type { DiceRolledEvent } from '@/types';
import type { CombatEventSent, CombatRoll } from '@/utils/rules/effects/combatEvent';
import { markedSecret } from '@/utils/combatEventRows';
import { isHiddenRoll } from '@/utils/secretRolls';

/**
 * Stable identity for a roll, used to dedupe the live socket stream against
 * history replayed from the server.
 *
 * Stored rolls carry their database id. A roll made while the session is paused
 * never reaches the server and has none, so it falls back to the roller and
 * timestamp — which is what the whole list keyed on before rolls had ids at all.
 */
export function rollKey(roll: DiceRolledEvent): string {
  return roll.id ?? roll.clientKey ?? `${roll.userId}-${roll.timestamp}`;
}

/**
 * The events with the eye closed: a secret event goes with the secret rolls. A target whose roll is one of the secret `rolls` (an NPC's save)
 * shows its outcome alone, as an onlooker reads it: no die, no total. `rolls`: every roll held, the secret ones among them.
 */
export function eventsWithoutSecret(events: Readonly<Record<string, CombatEventSent>>, rolls: readonly DiceRolledEvent[]): Record<string, CombatEventSent> {
  const secretRollIds = new Set(rolls.flatMap((r) => (isHiddenRoll(r) && r.id !== undefined ? [r.id] : [])));
  const isSecretRoll = (roll: CombatRoll | null | undefined) => roll != null && (markedSecret(roll) || (roll.rollId !== null && secretRollIds.has(roll.rollId)));
  return Object.fromEntries(Object.entries(events).filter(([, e]) => !e.secret).map(([id, e]): [string, CombatEventSent] => [id, {
    ...e,
    roll: isSecretRoll(e.roll) ? undefined : e.roll,
    targets: e.targets.map((t) => (isSecretRoll(t.roll) ? { ...t, roll: undefined } : t)),
  }]));
}
