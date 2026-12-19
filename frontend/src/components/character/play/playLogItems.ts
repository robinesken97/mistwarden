// Added for Mistwarden on 2026-12-19.
// ============================================
// The play page's log with the table's combat events in it (utils/combatEventRows mergeEventRolls): an event's rolls fold into its one
// entry, every other roll and every line of the page's own stays where it is. Oldest first, as the log keeps its entries.
// ============================================

import { loggedEvents, mergeEventRolls } from '@/utils/combatEventRows';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';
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
  const shown = viewerIsGm ? Object.fromEntries(Object.entries(events).filter(([id, e]) => !e.secret || own.has(id))) : events;
  return mergeEventRolls({ rolls, order: 'oldestFirst', events: shown, rendered: loggedEvents(shown, rolls, { full: entries.length >= PLAY_LOG_LIMIT }) })
    .map((item) => (item.kind === 'roll' ? item.roll.entry : { key: item.key, kind: 'event', event: item.event, rolls: item.rolls.flatMap((r) => (r.entry.kind === 'roll' ? [r.entry.roll] : [])) }));
}
