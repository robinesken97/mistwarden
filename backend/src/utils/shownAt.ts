// Added for Mistwarden on 2026-12-23.
/**
 * Since when a reader sees what the GM shows them, without a break.
 *
 * A gallery picture and a campaign document keep a date per reader in
 * `shownAt`: `{ [userId | '*']: ISO date | null }`. `*` is everyone without an
 * entry of their own; null is a date nobody knows, as on a row from before
 * the dates were kept. The map names the other readers, so no answer carries
 * it: a player is told their own date (shownAtFor), and never one that says
 * more than that. A lore note is shown to all or none, and keeps one date
 * (PersonalNote.sharedAt).
 */

import type { Prisma } from '@prisma/client';

/** Who sees a thing: every member, or these users. */
export type Viewers = 'everyone' | readonly string[];

const EVERYONE = '*';

const datesIn = (stored: unknown): Record<string, string | null> =>
  typeof stored === 'object' && stored !== null && !Array.isArray(stored) ? (stored as Record<string, string | null>) : {};

/** By the key's presence: a user's own null is not answered with everyone's date. */
function entry(stored: unknown, userId: string): string | null {
  const dates = datesIn(stored);
  return (userId in dates ? dates[userId] : dates[EVERYONE]) ?? null;
}

/** The dates to store once `after` see it and no longer `before`: who saw it already keeps theirs, everyone else gets `now`. */
export function shownAtAfter(stored: unknown, before: Viewers, after: Viewers, now: Date): Prisma.InputJsonObject {
  if (after === 'everyone') {
    if (before === 'everyone') return { [EVERYONE]: null, ...datesIn(stored) };
    return { ...Object.fromEntries(before.map((id) => [id, entry(stored, id)])), [EVERYONE]: now.toISOString() };
  }
  const sawIt = (id: string) => before === 'everyone' || before.includes(id);
  return Object.fromEntries(after.map((id) => [id, sawIt(id) ? entry(stored, id) : now.toISOString()]));
}

/** A date as a member who joined at `joinedAt` is told it: nothing was shown to them before that. An unknown date stays unknown. */
export function seenSince(shownAt: Date | string | null, joinedAt: Date): string | null {
  if (shownAt === null) return null;
  const at = new Date(shownAt);
  return (at > joinedAt ? at : joinedAt).toISOString();
}

/** Since when this member sees the picture or document. */
export function shownAtFor(stored: unknown, userId: string, joinedAt: Date): string | null {
  return seenSince(entry(stored, userId), joinedAt);
}

/** Newest first, what has no date last, then by id. */
export function byShownAt(a: { id: string; shownAt: string | null }, b: { id: string; shownAt: string | null }): number {
  if (a.shownAt !== b.shownAt) return (a.shownAt ?? '') > (b.shownAt ?? '') ? -1 : 1;
  return a.id < b.id ? -1 : 1;
}
