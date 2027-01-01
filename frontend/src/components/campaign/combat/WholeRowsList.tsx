// Added for Mistwarden on 2027-01-01.
/** A table card's list in groups of rows: as tall as the card has room for, and it always ends between two rows, never in one. */

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { SCROLL_TO_EDGE_CARD } from '@/components/ui/Modal';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { cn } from '@/utils/cn';

const ROWS = '.row, .library-row';

/** Where a list of `room` px ends so that no row is cut: under the last row that fits whole, at least under the first. `ends`: each row's lower edge. */
export const wholeRowsHeight = (ends: readonly number[], room: number) => Math.max(ends[0] ?? room, ...ends.filter((end) => end <= room));

/** For PromptCard `row` with `grouped`. With more rows than fit, a line under them says so and goes on by a page, or back to the top from the end. */
export default function WholeRowsList({ children }: { children: ReactNode }) {
  const own = useRef<HTMLLIElement | null>(null);
  const go = useRef<HTMLButtonElement>(null);
  const [scrolls, setScrolls] = useState(false);
  const { ref, more } = useScrollMore<HTMLLIElement>(own, 'y', 4);
  useLayoutEffect(() => {
    const fit = () => {
      const el = own.current;
      if (!el || el.scrollTop > 0) return;
      el.style.maxHeight = '';
      const line = go.current?.offsetHeight ?? 0;
      const over = el.scrollHeight > el.clientHeight + line + 1;
      setScrolls(over);
      if (!over) return;
      const top = el.getBoundingClientRect().top;
      el.style.maxHeight = `${wholeRowsHeight([...el.querySelectorAll(ROWS)].map((r) => r.getBoundingClientRect().bottom - top), el.clientHeight - (line ? 0 : 45))}px`;
    };
    fit();
    // The room is the notice column's: it changes with the window, the top cards and an open panel.
    const host = own.current?.closest('[data-notice-host]');
    const watch = host && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    if (host) watch?.observe(host);
    return () => watch?.disconnect();
  });
  const end = more === 'start';
  const Chevron = end ? ChevronUp : ChevronDown;
  return (
    <>
      <li ref={ref} data-scroll="rows"
        className={cn('-ml-2 min-h-0 max-h-[70dvh] snap-y snap-mandatory list-none overflow-y-auto overscroll-contain pl-2 [&_.library-row]:snap-end [&_.row]:snap-end',
          // The card's own 16 px counts toward the first head's 28.
          '[&_.row-group:first-child>.group-head:first-child]:[--sub-above:1rem]', SCROLL_TO_EDGE_CARD, scrollFade(more === 'none' || more === 'end' ? 'none' : 'start', { axis: 'y' }))}>
        {children}
      </li>
      {scrolls && (
        <li className="shrink-0 list-none">
          <button ref={go} type="button" onClick={() => { const el = own.current; el?.scrollTo({ top: end ? 0 : el.scrollTop + el.clientHeight, behavior: 'smooth' }); }}
            className="flex h-[2.8125rem] w-full items-center justify-center gap-1.5 border-t border-hairline text-base text-ink-secondary hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
            <Chevron aria-hidden="true" className="size-5" /><span className="[text-box:trim-both_cap_alphabetic]">{end ? 'Back to top' : 'More below'}</span>
          </button>
        </li>
      )}
    </>
  );
}
