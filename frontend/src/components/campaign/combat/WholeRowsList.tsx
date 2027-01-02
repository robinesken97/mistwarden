// Added for Mistwarden on 2027-01-01.
/** A table card's list in groups of rows: as tall as the card has room for. It starts with a whole row and ends with one, wherever it is scrolled to. */

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { SCROLL_TO_EDGE_CARD } from '@/components/ui/Modal';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { cn } from '@/utils/cn';

/** A head that is shut (FoldHead) is the last of its group and counts as a row. */
const ROWS = '.row, .library-row, .row-group > .group-head:last-child';

/** Where a list of `room` px ends so that no row is cut: under the last row that fits whole, at least under the first. `ends`: each row's lower edge. */
export const wholeRowsHeight = (ends: readonly number[], room: number) => Math.max(ends[0] ?? room, ...ends.filter((end) => end <= room));

/** Whether the line "More below" is worth its place: with it in `room` at least two rows stay hidden. */
export const wholeRowsLine = (ends: readonly number[], room: number) => ends.filter((end) => end > wholeRowsHeight(ends, room)).length > 1;

/** A row's own blank above its words and ring: cut off, nothing of the row is missing. */
const ROW_AIR = 12;

/** Blank under the last row, so that the list scrolled to its end starts with a whole row. `starts`: each row's upper edge. */
export const wholeRowsPad = (starts: readonly number[], ends: readonly number[], height: number) => {
  const most = (ends[ends.length - 1] ?? 0) - height;
  // The end of a row is where the next begins, or the head above it.
  const start = Math.min(...[0, ...starts, ...ends.slice(0, -1)].filter((at) => at >= most - ROW_AIR));
  return most > 0 && Number.isFinite(start) ? Math.max(0, start - most) : 0;
};

/** What to clip off the lower edge at `top`: the row that is cut there, unless it is taller than the list. */
export const wholeRowsClip = (ends: readonly number[], top: number, height: number) => {
  const whole = ends.filter((end) => end <= top + height + 1).pop() ?? 0;
  return whole > top ? Math.max(0, top + height - whole) : 0;
};

const edgesOf = (el: HTMLElement, edge: 'top' | 'bottom') => {
  const top = el.getBoundingClientRect().top - el.scrollTop;
  return [...el.querySelectorAll(ROWS)].map((r) => (r.matches('.group-head') ? r.parentElement! : r).getBoundingClientRect()[edge] - top);
};
const endsOf = (el: HTMLElement) => edgesOf(el, 'bottom');
/** `settled`: what comes under the list closes up to its last whole row. While it scrolls that stands still, so nothing jumps row by row. */
const clip = (el: HTMLElement, settled: boolean) => {
  // Without a height of its own the one row that is left over shows its upper part under the fade.
  if (!el.style.maxHeight) { el.style.clipPath = el.style.marginBottom = ''; return; }
  const cut = wholeRowsClip(endsOf(el), el.scrollTop, el.clientHeight);
  if (settled) el.style.marginBottom = cut > 1 ? `${-cut}px` : '';
  const off = Math.max(cut, -parseFloat(el.style.marginBottom || '0'));
  // One more for the whole row's hairline: the line of the button stands there.
  el.style.clipPath = off > 1 ? `inset(0 0 ${off + 1}px 0)` : '';
};
/** No step of a scroll for so long: it has come to rest (Safari knows `scrollend` only from 26.2). */
const SETTLED_MS = 140;

/** For PromptCard `row` with `grouped`. With two rows or more that do not fit, a line under them says so and goes on by a page, or back to the top from the end; a single one shows its upper part instead, unless no more than its air is cut. */
export default function WholeRowsList({ children }: { children: ReactNode }) {
  const own = useRef<HTMLLIElement | null>(null);
  const go = useRef<HTMLButtonElement>(null);
  const rest = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(rest.current), []);
  const [scrolls, setScrolls] = useState(false);
  const [moving, setMoving] = useState(false);
  const { ref, more } = useScrollMore<HTMLLIElement>(own, 'y', ROW_AIR);
  useLayoutEffect(() => {
    const fit = () => {
      const el = own.current;
      // Measured at rest: coming to rest renders once more.
      if (!el || moving) return;
      if (el.scrollTop === 0) {
        el.style.maxHeight = el.style.paddingBottom = el.style.marginBottom = '';
        // Measured without the line (`hidden`: the card's foot counts it no more), so the answer never depends on the one before.
        const below = go.current?.parentElement;
        const line = go.current?.offsetHeight ?? 45;
        const beside = below && el.clientHeight;
        if (below) below.hidden = true;
        const over = el.scrollHeight - el.clientHeight;
        const room = el.clientHeight - line;
        if (below) below.hidden = false;
        // Only the air under the last row is cut: no row is, so nothing would say that it goes on.
        const lined = over > 1 && (over <= ROW_AIR || wholeRowsLine(endsOf(el), room));
        setScrolls(lined);
        if (lined) el.style.maxHeight = `${wholeRowsHeight(endsOf(el), beside ?? room)}px`;
      }
      el.style.paddingBottom = `${wholeRowsPad(edgesOf(el, 'top'), endsOf(el), el.clientHeight)}px`;
      clip(el, true);
    };
    fit();
    // The room is the notice column's: it changes with the window, the top cards and an open panel.
    const host = own.current?.closest('[data-notice-host]');
    const watch = host && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
    if (host) watch?.observe(host);
    // A group that opens or shuts.
    for (const group of own.current?.children ?? []) watch?.observe(group);
    return () => watch?.disconnect();
  });
  const end = more === 'start';
  const Chevron = end ? ChevronUp : ChevronDown;
  return (
    <>
      <li ref={ref} data-scroll="rows" onScroll={({ currentTarget: el }) => { clip(el, false); setMoving(true); clearTimeout(rest.current); rest.current = setTimeout(() => setMoving(false), SETTLED_MS); }}
        className={cn('-ml-2 min-h-0 max-h-[70dvh] snap-y snap-mandatory list-none overflow-y-auto overscroll-contain pl-2 [&_.group-head]:scroll-mt-4 [&_.group-head]:snap-start [&_.library-row]:snap-start [&_.row]:snap-start',
          // The card's own 16 px counts toward the first head's 28.
          '[&_.row-group:first-child>.group-head:first-child]:[--sub-above:1rem]', SCROLL_TO_EDGE_CARD, !scrolls && scrollFade(more, { axis: 'y' }))}>
        {children}
      </li>
      {scrolls && (
        <li className="shrink-0 list-none">
          <button ref={go} type="button" onClick={() => {
            const el = own.current;
            if (!el) return;
            // On to the first row that does not show whole yet.
            const ends = endsOf(el);
            const next = ends.findIndex((e) => e > el.scrollTop + el.clientHeight + 1);
            el.scrollTo({ top: end ? 0 : ends[next - 1] ?? el.scrollTop + el.clientHeight, behavior: 'smooth' });
          }}
            className="flex h-[2.8125rem] w-full items-center justify-center gap-1.5 border-t border-hairline text-base text-ink-secondary hover:text-ink focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
            <Chevron aria-hidden="true" className="size-5" /><span className="[text-box:trim-both_cap_alphabetic]">{end ? 'Back to top' : 'More below'}</span>
          </button>
        </li>
      )}
    </>
  );
}
