// Added for Mistwarden on 2026-12-23.
import { dayText } from '@/utils/format';

/** Made once: one for each entry of a long log takes longer than drawing it. */
const CLOCK = new Intl.DateTimeFormat([], { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/**
 * When something in the log happened: how long ago within the hour, else the clock, with the day where it was not today ("Yesterday 20:14",
 * "14 Dec 20:14"), and the year where that was another one. `formatRelativeTime` writes "31m ago" or "31 minutes ago", not the approved log's "31 min ago".
 */
export function logTime(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (minutes >= 0 && minutes < 60) return minutes < 1 ? 'just now' : `${minutes} min ago`;
  const clock = CLOCK.format(at);
  if (at.toDateString() === now.toDateString()) return clock;
  // By the calendar, not 24 hours: a day may have 23 or 25.
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  return `${at.toDateString() === yesterday.toDateString() ? 'Yesterday' : dayText(at, now)} ${clock}`;
}
