// Added for Mistwarden on 2027-01-01.
/**
 * How many rows of a long list to draw: first those the screen holds, and ROWS_AT_ONCE more each time the end of what is drawn
 * comes near the part on screen, which it does at once where the screen holds them all. A list of two thousand rows then costs what its first screens cost, on every letter of a search too.
 * Put `end` on an empty element after the drawn rows while there are more of them.
 *
 * `of` names the list (its search, filters and order): another one starts at its first rows again, the same one read anew
 * keeps its place. Without IntersectionObserver every row is drawn.
 */

import { startTransition, useCallback, useState } from 'react';
import { paint } from '@/utils/afterPaint';

export const ROWS_AT_ONCE = 25;
/** The lowest row of any list, px: no screen holds more of them, so a picker opens at its full height (LibraryPicker.tsx). */
const ROW_MIN = 44;
/** As many rows as the screen can hold. */
export const firstRows = () => Math.ceil(window.innerHeight / ROW_MIN);
/**
 * How far under the part on screen the next rows are drawn: as far as a strong flick goes at once. One that meets the end stops
 * there, and the browser then holds on to that end while the next rows come in above it, a long way from where the flick went.
 */
const AHEAD = '3000px';
/** How long nobody has typed before they are, ms. */
const PAUSE = 200;

/** The box that scrolls the list. The observer's margin counts only from that one. */
function scrollerOf(element: Element): Element | null {
  // The Library's lists name theirs: to find it by its style, the browser works out the page's styles at every letter of a search.
  const named = element.closest('[data-library-scroll]');
  if (named) return named;
  for (let at = element.parentElement; at; at = at.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  }
  return null;
}

export function useRowsNear(total: number, of: string): { drawn: number; end: (element: HTMLElement | null) => (() => void) | undefined } {
  const [grown, setGrown] = useState(() => ({ of, drawn: firstRows() }));
  const drawn = typeof IntersectionObserver === 'undefined' ? total : Math.min(total, grown.of === of ? grown.drawn : firstRows());
  // The list became another one, as at each letter of a search: the screen is full already, and the rows under it wait for a
  // pause, or every letter draws them for the next one to take away.
  const typing = grown.of !== of;
  // Another function with each number drawn, so the end is looked at anew where it still is near.
  const end = useCallback((element: HTMLElement | null) => {
    if (!element) return undefined;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) startTransition(() => setGrown({ of, drawn: drawn + ROWS_AT_ONCE }));
    }, { root: scrollerOf(element), rootMargin: AHEAD });
    const look = () => observer.observe(element);
    const timer = typing && paint.waits ? setTimeout(look, PAUSE) : look();
    return () => { clearTimeout(timer ?? undefined); observer.disconnect(); };
  }, [of, drawn, typing]);
  return { drawn, end };
}

/**
 * One count of drawn rows shared by the folders of a list, whose rows are only known as they are drawn: `take` gives the part
 * of a folder that is still within it, `more` says once all have taken whether rows are left out. Make one for each render,
 * with the `drawn` of useRowsNear(Infinity, ...).
 */
export function sharedRows(drawn: number): { take: <T>(rows: T[]) => T[]; more: () => boolean } {
  let asked = 0;
  return {
    take: (rows) => {
      const part = rows.slice(0, Math.max(0, drawn - asked));
      asked += rows.length;
      return part;
    },
    more: () => asked > drawn,
  };
}
