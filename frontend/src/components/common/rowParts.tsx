// ============================================
// The pieces the pages outside the table put into a row (ui/Row): the second line's facts and the "..." at its end.
// ============================================

import type { ReactNode } from 'react';
import { RowMore } from '@/components/campaign/panelList';

/** A second line's parts, parted by short hairlines; an absent part leaves no gap. */
export const facts = (...parts: ReactNode[]) => (
  <span className="library-row-parts">{parts.filter(Boolean).map((part, i) => <span key={i}>{part}</span>)}</span>
);

/** "Updated today", "Last played 2 weeks ago": how long ago, in the words the lists use. */
export function since(what: string, date: string | Date, now: number = Date.now()): string {
  const days = Math.floor((now - new Date(date).getTime()) / 86_400_000);
  const ago = (n: number, unit: string) => `${what} ${n} ${unit}${n === 1 ? '' : 's'} ago`;
  if (days <= 0) return `${what} today`;
  if (days === 1) return `${what} yesterday`;
  if (days < 7) return ago(days, 'day');
  if (days < 30) return ago(Math.floor(days / 7), 'week');
  if (days < 365) return ago(Math.floor(days / 30), 'month');
  return ago(Math.floor(days / 365), 'year');
}

// The row's "..." stands in a slot of its own, its 44 px reaching into the row's air, its symbol on the text line.
const SLOT = 'relative z-10 -my-2 flex w-11 shrink-0 justify-end';
// `tight` (the pages' sketches): the slot is only as wide as the dots need, their 44 px overhanging into the gap.
const TIGHT = 'w-5.5!';

/** A row's "...", or with nothing to offer its empty slot, so the control before it stays in one column. */
export function EndMore({ tight = false, ...props }: Partial<Parameters<typeof RowMore>[0]> & { tight?: boolean }) {
  return (
    <span className={tight ? `${SLOT} ${TIGHT}` : SLOT}>
      {props.name !== undefined && <span className="-mr-3.5"><RowMore {...(props as Parameters<typeof RowMore>[0])} /></span>}
    </span>
  );
}
