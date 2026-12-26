// Added for Mistwarden on 2026-12-14.
// ============================================
// FeedLine: one line of a log or feed (rolls, casts, triggers, heals), its
// parts set apart by colour (ui rules): who in the accent, semibold; what (a
// spell, an item, an amount) in full ink, bold; filler words and details
// muted. 14/20, 10 px above and below, a hairline between two lines; an
// optional 12/16 line under it (the round, the time). Mock: base.css `.log`.
//
//   <FeedLine when="Round 4"><Who>Brann</Who> set off <What>Glyph of Warding</What></FeedLine>
//
// Who and What also make PromptCard's lead line, both in ink there.
// ============================================

import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';

/** Who did it: ink and bold in a card; in a log (`log`) the accent, semibold (its readable ink, so a light theme keeps the contrast). */
export function Who({ children, log }: { children: ReactNode; log?: boolean }) {
  return <span className={log ? 'font-semibold text-brand-ink' : 'font-bold text-ink'}>{children}</span>;
}

/** What it was: full ink, bold. */
export function What({ children }: { children: ReactNode }) {
  return <b className="font-bold text-ink">{children}</b>;
}

export interface FeedLineProps {
  children: ReactNode;
  /** A muted 12/16 line under it, 6 px below: the round or the time. */
  when?: ReactNode;
  className?: string;
}

/** One feed line: the words between Who and What are muted. A list of them is a `<ul>`; each line brings its hairline. */
export function FeedLine({ children, when, className }: FeedLineProps) {
  return (
    <li className={cn('list-none border-t border-hairline py-2.5 text-sm leading-5 text-ink-muted first:border-t-0', className)}>
      <span className="block">{children}</span>
      {when && <span className="mt-1.5 block text-xs leading-4">{when}</span>}
    </li>
  );
}
