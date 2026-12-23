// Added for Mistwarden on 2026-12-23.
/**
 * What the log holds of its campaign, and how live entries, pages of history and the cap change it. Pure; hooks/useLogStream.ts reads,
 * listens and keeps it. It has its own events: the combat store empties on a rejoin and lets a fight's go when it ends.
 */

import type { CampaignLogItem, CampaignLogPage, DiceRolledEvent, Message } from '@/types';
import { behind } from '@/stores/combatEventsStore';
import { isPending } from '@/utils/chatMessages';
import { LOGGED_KINDS } from '@/utils/combatEventRows';
import { rollKey } from '@/utils/diceLog';
import { mergeMessages } from '@/utils/messageMerge';
import type { CombatEventSent } from '@/utils/rules/effects/combatEvent';

/** A page read: `end` is its oldest entry's time (null: nothing came yet, the only page then), `next` what the server reads on from (null: nothing older). */
interface HeldPage { end: string | null; next: string | null }

export interface HeldLog {
  /** Newest first, with every event's own rolls. */
  rolls: DiceRolledEvent[];
  events: Readonly<Record<string, CombatEventSent>>;
  /** Oldest first, those still being sent among them. */
  messages: Message[];
  /** Newest first. What came live stands above the first. */
  pages: HeldPage[];
  /** How many entries the reader's last "Load older" left, 0 once they are back at the newest. */
  afterOlder: number;
}

export const NOTHING_HELD: HeldLog = { rolls: [], events: {}, messages: [], pages: [], afterOlder: 0 };

/** Entries held at the newest, and at least how many while the reader is scrolled up. */
export const MAX_HELD = 400;
export const MAX_HELD_SCROLLED_UP = 800;

/** As the server counts a page's entries: an event is one with all its rolls. */
export const countOf = ({ rolls, events, messages }: HeldLog) =>
  messages.length + Object.keys(events).length + rolls.filter((r) => !(r.combatEventId && events[r.combatEventId])).length;
const lastPage = (held: HeldLog): HeldPage | undefined => held.pages[held.pages.length - 1];
/** Where "Load older" goes on; null: nothing older, or nothing read yet. */
export const nextOf = (held: HeldLog) => lastPage(held)?.next ?? null;
/** How far back the log is read; '' where it is read to its start, or not at all. */
export const sinceOf = (held: HeldLog) => (nextOf(held) === null ? '' : lastPage(held)?.end ?? '');

/** The entries an item is drawn as: an event the log does not draw leaves its rolls. */
const drawn = (item: CampaignLogItem) => (item.kind === 'event' && !LOGGED_KINDS.has(item.event.kind) ? item.rolls.length : 1);
export const drawnIn = (pages: readonly CampaignLogPage[]) => pages.flatMap((p) => p.items).reduce((sum, item) => sum + drawn(item), 0);

const timeOf = (item: CampaignLogItem) => (item.kind === 'roll' ? item.roll.timestamp : item.kind === 'event' ? item.event.createdAt : item.message.createdAt);
/** Whether a page ends at or before `since`. */
export const reaches = (page: CampaignLogPage, since: string) => page.pagination.nextCursor === null || (page.items.length > 0 && timeOf(page.items[page.items.length - 1]) <= since);

/** The server's order of rolls, newest first. */
const newestFirst = (a: DiceRolledEvent, b: DiceRolledEvent) =>
  Date.parse(b.timestamp) - Date.parse(a.timestamp) || (rollKey(a) < rollKey(b) ? 1 : rollKey(a) > rollKey(b) ? -1 : 0);

/** `rolls` with others put in, each once; the later copy of one stays. */
function withRolls(rolls: readonly DiceRolledEvent[], more: readonly DiceRolledEvent[]): DiceRolledEvent[] {
  return [...new Map([...rolls, ...more].map((r) => [rollKey(r), r])).values()].sort(newestFirst);
}

// ── Live ──

/** A roll listed already (sent twice, or read with the history while it was on its way) is not put in again. */
export function rollArrived(held: HeldLog, roll: DiceRolledEvent): HeldLog {
  return held.rolls.some((r) => rollKey(r) === rollKey(roll)) ? held : { ...held, rolls: withRolls(held.rolls, [roll]) };
}

export function eventArrived(held: HeldLog, event: CombatEventSent): HeldLog {
  return behind(event, held.events[event.id]) ? held : { ...held, events: { ...held.events, [event.id]: event } };
}

/** The DM cleared the dice history: rolls and events go, a pause's own among them, what was said stays. */
export const historyCleared = (held: HeldLog): HeldLog => ({ ...held, rolls: [], events: {} });

/** `now` as this browser dates an entry of its own: after everything held, its clock may be slow. */
export function datedLast(held: HeldLog, now: string): string {
  const newest = [held.rolls[0]?.timestamp, ...Object.values(held.events).map((e) => e.createdAt), held.messages[held.messages.length - 1]?.createdAt]
    .reduce<string>((max, at) => (at && at > max ? at : max), '');
  return now > newest ? now : new Date(Date.parse(newest) + 1).toISOString();
}

// ── History ──

/** The keys of what came live while a read was on its way: rollKey, an event's id, a message's id. */
export type Arrived = ReadonlySet<string>;

/** `held` with the pages' items. The server's copy wins, but for an event that came live during the read and is not behind it. */
function withItems(held: HeldLog, pages: readonly CampaignLogPage[], arrived: Arrived): HeldLog {
  const items = pages.flatMap((p) => p.items);
  const events = { ...held.events };
  for (const item of items) {
    if (item.kind !== 'event') continue;
    const mine = events[item.event.id];
    if (!mine || !arrived.has(mine.id) || behind(mine, item.event)) events[item.event.id] = item.event;
  }
  // A page that brought nothing only moves on where the one before it ended.
  const read = [...held.pages];
  for (const page of pages) {
    const { nextCursor: next } = page.pagination;
    const last = read[read.length - 1];
    if (page.items.length > 0) read.splice(last?.end === null ? -1 : read.length, 1, { end: timeOf(page.items[page.items.length - 1]), next });
    else if (last) read[read.length - 1] = { ...last, next };
    else read.push({ end: null, next });
  }
  return {
    ...held,
    rolls: withRolls(held.rolls, items.flatMap((i) => (i.kind === 'roll' ? [i.roll] : i.kind === 'event' ? i.rolls : []))),
    events,
    messages: mergeMessages(held.messages, items.flatMap((i) => (i.kind === 'message' ? [i.message] : []))),
    pages: read,
  };
}

/**
 * The newest pages, read again or for the first time: they take the place of all that is held (what was cleared, deleted or changed while
 * this page was away is so here too), but for a pause's rolls, messages not sent yet, and what came during the read.
 */
export function newestRead(held: HeldLog, pages: readonly CampaignLogPage[], arrived: Arrived): HeldLog {
  return withItems({
    rolls: held.rolls.filter((r) => !r.id || arrived.has(rollKey(r))),
    events: Object.fromEntries(Object.entries(held.events).filter(([id]) => arrived.has(id))),
    messages: held.messages.filter((m) => isPending(m) || arrived.has(m.id)),
    pages: [],
    afterOlder: held.afterOlder,
  }, pages, arrived);
}

/** An older page the reader asked for: it joins on only where the list still ends where it was read from. */
export function olderRead(held: HeldLog, page: CampaignLogPage, from: string, arrived: Arrived): HeldLog {
  if (nextOf(held) !== from) return held;
  const next = withItems(held, [page], arrived);
  return { ...next, afterOlder: countOf(next) };
}

// ── The cap ──

const mostOf = (held: HeldLog, atNewest: boolean) => (atNewest ? MAX_HELD : Math.max(MAX_HELD_SCROLLED_UP, held.afterOlder + MAX_HELD));

/** Over the cap with one page left: only reading the newest again gives the server's place to go on from. */
export const needsRereading = (held: HeldLog, atNewest: boolean) => atNewest && held.pages.length === 1 && countOf(held) > MAX_HELD;

/**
 * `held` with its oldest pages let go, whole, until it fits: a page's end is the only place the server gave to read on from. An event goes
 * with its rolls. While the reader is scrolled up the most is higher, so what they read, or brought back to read, stays while the table plays.
 */
export function withinCap(held: HeldLog, atNewest: boolean): HeldLog {
  const most = mostOf(held, atNewest);
  let kept = atNewest && held.afterOlder !== 0 ? { ...held, afterOlder: 0 } : held;
  while (countOf(kept) > most && kept.pages.length > 1) {
    const pages = kept.pages.slice(0, -1);
    const end = pages[pages.length - 1].end ?? '';
    const { events } = kept;
    kept = {
      ...kept,
      pages,
      rolls: kept.rolls.filter((r) => ((r.combatEventId && events[r.combatEventId]?.createdAt) || r.timestamp) >= end),
      events: Object.fromEntries(Object.entries(events).filter(([, e]) => e.createdAt >= end)),
      messages: kept.messages.filter((m) => isPending(m) || m.createdAt >= end),
    };
  }
  return kept;
}
