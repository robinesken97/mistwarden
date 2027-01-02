// Added for Mistwarden on 2027-01-02.
/**
 * The DM's Undo of what was applied (`combat.undo`, backend services/takeBack.ts): which events have a card for it, and what the button of an event,
 * or of one target, does next. Everything is read off the event as the DM is sent it.
 */

import { allEvents, targetTokenId, type CombatEventsState } from '@/stores/combatEventsStore';
import type { CombatEventSent, CombatTargetSent } from '@/utils/rules/effects/combatEvent';

/** So many of the newest applied events keep their card (as backend services/combatEvents.ts UNDO_CARDS sends them after a reload). */
export const UNDO_CARDS = 5;

/** What `combat.undo` is asked, and the word of the button. */
export interface Undo { label: string; targetTokenId?: string; again?: true; changedToo?: true }

/** How long the server keeps what an event changed (backend services/takeBack.ts KEPT_MS). */
const KEPT_MS = 24 * 3600_000;

/** Whether the DM can still take this event back, from its card or its entry in the log. */
export const mayTakeBack = (e: CombatEventSent): boolean => e.stage === 'applied' && e.undoable === true && Date.now() - Date.parse(e.createdAt) < KEPT_MS;

/** Oldest first, so that the newest is the one that stands open (ui/noticeFold.ts). */
export const undoCards = (s: Pick<CombatEventsState, 'events' | 'closed'>): CombatEventSent[] =>
  allEvents({ events: s.events, prompts: {}, offers: {} }).filter((e) => e.stage === 'applied' && e.undoable).slice(-UNDO_CARDS).filter((e) => !s.closed.includes(e.id));

/** Whether the event put something on this target, which can be taken back or is. */
const touched = (t: CombatTargetSent): boolean => t.takenBack === true || t.damage?.applied === true || t.heal?.applied === true || t.consequences?.some((c) => c.status === 'applied') === true;

/** What comes next for these targets: take back, then what was left alone, then put on again. */
function next(targets: readonly CombatTargetSent[], all: boolean): Undo {
  if (targets.some((t) => !t.takenBack)) return { label: all && targets.some((t) => t.takenBack) ? 'Undo the rest' : 'Undo' };
  return targets.some((t) => t.leftAsIs) ? { label: 'Undo that too', changedToo: true } : { label: 'Apply again', again: true };
}

export function undoAll(event: CombatEventSent): Undo {
  const on = event.targets.filter(touched);
  return next(on.length > 0 ? on : event.targets, true);
}

/** The same for one target; null where nothing of the event is on it. */
export function undoOf(event: CombatEventSent, tokenId: string): Undo | null {
  const target = event.targets.find((t) => targetTokenId(t) === tokenId);
  return target && touched(target) ? { ...next([target], false), targetTokenId: tokenId } : null;
}

/** What an undo did not take back, and why, in the card's own line; null for nothing to say. */
export function takenBackNote(event: CombatEventSent): string | null {
  const on = event.targets.filter(touched);
  const back = on.filter((t) => t.takenBack);
  const lines = on.flatMap((t) => [...(t.leftAsIs ?? []).map(({ what, now, back: was }) => `${what} changed since, left as is: ${now} now, ${was} without this.`), ...(t.ranOn ?? [])]);
  return [...(back.length > 0 && back.length === on.length ? ['Taken back.'] : []), ...new Set(lines)].join(' ') || null;
}
