// ============================================
// ScrollCue: a sign that a sideways row has more past its ends
//
// A row that scrolls sideways and stops at an item's edge reads as all there
// is, all the more on a phone, which shows no scrollbar until the row moves.
// So an end with more past it fades out (scrollFade) under a chevron
// (ScrollChevrons), which is only for the eye: the row's items are reached by
// scrolling it, a swipe, or the keyboard as before. useScrollMore says which
// ends have more, following the row as it scrolls, as it or the window
// resizes, and as its items change.
//
// The Admin Panel's tabs below 1024 px, the compact Draw strip's tools and
// the compact Dice panel's quick rolls carry it. A list that scrolls up and
// down (axis 'y', the rail's popovers) fades at its top and foot the same way.
// ============================================

import { useCallback, useEffect, useState, type RefCallback, type RefObject } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/utils/cn';

/** Which ends of a sideways row have more beyond them. */
export type ScrollMore = 'none' | 'start' | 'end' | 'both';

/** A row scrolls sideways ('x') or a list up and down ('y'). */
export type ScrollAxis = 'x' | 'y';

/** Which ends of `row` have more beyond them, as it is scrolled now. */
export function scrollMore(row: HTMLElement, axis: ScrollAxis = 'x', slack = 1): ScrollMore {
  const [at, shown, all] = axis === 'y' ? [row.scrollTop, row.clientHeight, row.scrollHeight] : [row.scrollLeft, row.clientWidth, row.scrollWidth];
  const start = at > 1;
  const end = at + shown < all - slack;
  return start && end ? 'both' : start ? 'start' : end ? 'end' : 'none';
}

/** The fade on each end with more past it, 4rem long. */
const FADE: Record<Exclude<ScrollMore, 'none'>, string> = {
  start: '[mask-image:linear-gradient(to_right,transparent,black_4rem)]',
  end: '[mask-image:linear-gradient(to_left,transparent,black_4rem)]',
  both: '[mask-image:linear-gradient(to_right,transparent,black_4rem,black_calc(100%_-_4rem),transparent)]',
};

/** The same, drawn below 1024 px only, for a row that scrolls only there. */
const FADE_BELOW_LG: Record<Exclude<ScrollMore, 'none'>, string> = {
  start: 'max-lg:[mask-image:linear-gradient(to_right,transparent,black_4rem)]',
  end: 'max-lg:[mask-image:linear-gradient(to_left,transparent,black_4rem)]',
  both: 'max-lg:[mask-image:linear-gradient(to_right,transparent,black_4rem,black_calc(100%_-_4rem),transparent)]',
};

/** A list's fade at its top, its foot or both, 3rem long; `--foot-fade` sets the foot's. */
const FADE_Y: Record<Exclude<ScrollMore, 'none'>, string> = {
  start: '[mask-image:linear-gradient(to_bottom,transparent,black_3rem)]',
  end: '[mask-image:linear-gradient(to_top,transparent,black_var(--foot-fade,3rem))]',
  both: '[mask-image:linear-gradient(to_bottom,transparent,black_3rem,black_calc(100%_-_var(--foot-fade,3rem)),transparent)]',
};

const CONTROLS = 'button, input, textarea, [role=radiogroup], [role=combobox]';
/**
 * How much of `height`, a list's most in pixels, it gives up so that its foot runs through a control: ending just under one it would
 * look as if that were the last. Nothing where the list shows whole, where 1.25rem of the next control shows, or 3rem of what else follows.
 */
export function footCut(list: HTMLElement, height: number): number {
  if (list.scrollHeight <= height + 1) return 0;
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize || '16');
  const foot = list.getBoundingClientRect().top - list.scrollTop + height;
  const boxes = [...list.querySelectorAll(CONTROLS)].map((c) => c.getBoundingClientRect());
  const under = Math.min(...boxes.map((box) => foot - box.bottom).filter((left) => left >= 0));
  return under < 3 * rem && !boxes.some((box) => box.bottom > foot && foot - box.top >= 1.25 * rem) ? Math.round(under + 0.75 * rem) : 0;
}

/** The row's fade for `more`, if it has more past an end; `belowLg` draws it below 1024 px only; `axis` 'y' fades a list's top and foot. */
export function scrollFade(more: ScrollMore, { belowLg = false, axis = 'x' }: { belowLg?: boolean; axis?: ScrollAxis } = {}): string | undefined {
  if (more === 'none') return undefined;
  if (axis === 'y') return FADE_Y[more];
  return (belowLg ? FADE_BELOW_LG : FADE)[more];
}

/**
 * Which ends of a sideways row have more past them, followed as it scrolls,
 * as it or the window resizes, and as its items change (one is added, or a
 * label changes). Put `ref` on the row; `rowRef`, given, is kept pointing at
 * it too. `slack` is what may be hidden at the far end without a fade: a
 * list whose last row's air alone is cut has no more to show. `cutRow` sets
 * --foot-cut (footCut) on the card around a list, whose height gives it up.
 */
export function useScrollMore<T extends HTMLElement>(rowRef?: RefObject<T | null>, axis: ScrollAxis = 'x', slack = 1, cutRow = false): { ref: RefCallback<T>; more: ScrollMore } {
  const [row, setRow] = useState<T | null>(null);
  const [more, setMore] = useState<ScrollMore>('none');

  const ref = useCallback<RefCallback<T>>((element) => {
    if (rowRef) rowRef.current = element;
    setRow(element);
  }, [rowRef]);

  useEffect(() => {
    if (!row) {
      setMore('none');
      return undefined;
    }
    let cut = 0;
    const measure = () => {
      if (cutRow) {
        // Its exact height and a whole cut: rounded ones would add up to another cut each time, and the card would never rest.
        cut = footCut(row, row.getBoundingClientRect().height + cut);
        row.parentElement?.style.setProperty('--foot-cut', `${cut}px`);
      }
      setMore(scrollMore(row, axis, slack));
    };
    measure();
    row.addEventListener('scroll', measure, { passive: true });
    const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    resized?.observe(row);
    // Once for all that changes before the next frame: to measure, the browser lays the list out.
    let frame = 0;
    const soon = () => { frame ||= requestAnimationFrame(() => { frame = 0; measure(); }); };
    const changed = typeof MutationObserver === 'undefined' ? null : new MutationObserver(soon);
    // `hidden` too: a tab panel shown in another's place changes what there is to scroll. So does a row that has
    // finished opening in place (ui/Unfold).
    changed?.observe(row, { childList: true, subtree: true, characterData: true, attributeFilter: ['hidden', 'data-unfolding'] });
    return () => {
      row.removeEventListener('scroll', measure);
      resized?.disconnect();
      changed?.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [row, axis, slack, cutRow]);

  return { ref, more };
}

export interface ScrollChevronsProps {
  more: ScrollMore;
  /** Where the start's chevron sits, in the row's positioned parent, such as `left-0`. */
  start: string;
  /** Where the end's chevron sits, such as `right-0`. */
  end: string;
  /** Each chevron's colour, and when it shows. */
  className?: string;
}

/**
 * A chevron on each end of the row with more past it, for the eye only:
 * hidden from a screen reader and taking no press. Drawn after the row in
 * its parent, which is positioned while either shows.
 */
export function ScrollChevrons({ more, start, end, className }: ScrollChevronsProps) {
  const mark = (side: string) => cn('pointer-events-none absolute', side, 'top-1/2 h-4 w-4 -translate-y-1/2', className);
  return (
    <>
      {(more === 'start' || more === 'both') && <ChevronLeft aria-hidden="true" className={mark(start)} />}
      {(more === 'end' || more === 'both') && <ChevronRight aria-hidden="true" className={mark(end)} />}
    </>
  );
}
