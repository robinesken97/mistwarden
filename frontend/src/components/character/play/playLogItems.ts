// Added for Mistwarden on 2026-12-19.
// ============================================
// The play page's log with the table's combat events in it (utils/combatEventRows mergeEventRolls): an event's rolls fold into its one
// entry, every other roll and every line of the page's own stays where it is. Oldest first, as the log keeps its entries.
// ============================================

import { loggedEvents, markedSecret, mergeEventRolls } from '@/utils/combatEventRows';
import type { CombatEventSent, CombatRoll } from '@/utils/rules/effects/combatEvent';
import type { DiceRolledEvent } from '@/types';
import { PLAY_LOG_LIMIT, type PlayLogEntry } from './usePlayRolls';

export type PlayLogItem = PlayLogEntry | { key: string; kind: 'event'; event: CombatEventSent; rolls: DiceRolledEvent[] };

/**
 * `viewerIsGm`: this log leaves other people's secret rolls out, a GM's too (usePlayRolls: the page is open at the table), so a GM sees a
 * secret event here only where one of its rolls is in the log, their own. A player is sent a secret event only as its actor's controller.
 */
export function playLogItems(entries: readonly PlayLogEntry[], events: Readonly<Record<string, CombatEventSent>>, viewerIsGm: boolean): PlayLogItem[] {
  const rolls = entries.map((entry) => (entry.kind === 'roll'
    ? { id: entry.roll.id, combatEventId: entry.roll.combatEventId, timestamp: entry.roll.timestamp, entry }
    : { id: undefined, timestamp: entry.timestamp, entry }));
  const own = new Set(rolls.map((r) => r.combatEventId));
  const visible = viewerIsGm ? Object.fromEntries(Object.entries(events).filter(([id, e]) => !e.secret || own.has(id))) : events;
  // A roll of an event that is not in this log is a secret one (other people's are left out) or older than the history: its row shows the outcome only.
  const known = new Set(rolls.flatMap((r) => (r.id === undefined ? [] : [r.id])));
  const hidden = (roll: CombatRoll | null | undefined) => roll != null && roll.rollId !== null && !known.has(roll.rollId) && (markedSecret(roll) || viewerIsGm);
  const shown = Object.fromEntries(Object.entries(visible).map(([id, e]): [string, CombatEventSent] => [id, {
    ...e,
    roll: hidden(e.roll) ? undefined : e.roll,
    targets: e.targets.map((t) => (hidden(t.roll) ? { ...t, roll: undefined } : t)),
  }]));
  return mergeEventRolls({ rolls, order: 'oldestFirst', events: shown, rendered: loggedEvents(shown, rolls, { full: entries.length >= PLAY_LOG_LIMIT }) })
    .map((item) => (item.kind === 'roll' ? item.roll.entry : { key: item.key, kind: 'event', event: item.event, rolls: item.rolls.flatMap((r) => (r.entry.kind === 'roll' ? [r.entry.roll] : [])) }));
}
