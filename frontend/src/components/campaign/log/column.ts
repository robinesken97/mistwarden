// Added for Mistwarden on 2026-12-22.
// The width of the roll log's right column, measured: CSS cannot share one width over cards that are no cells of one grid.

import { useCallback, useLayoutEffect, useRef, useState } from 'react';

/** The words that stand in the column: the cards' under their number and the events' outcomes. */
const WORDS = '[data-figure-word], [data-outcome]';

/**
 * [ref of the list, width of its column]: the longest piece of a word that does not break ("slashing +", "to hit"), at least the number's
 * box (`least`, in rem). The width of the longest word there is ("bludgeoning") where nothing can be measured.
 */
export function useColumn(least: number) {
  const ref = useRef<HTMLUListElement>(null);
  const [width, setWidth] = useState('5.0625rem');
  const measure = useCallback(() => {
    const list = ref.current;
    if (!list?.offsetWidth) return; // not shown: nothing to measure
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const words = [...list.querySelectorAll<HTMLElement>(WORDS)].map((word) => {
      const before = word.style.width;
      word.style.width = 'min-content';
      const px = word.offsetWidth;
      word.style.width = before;
      return px / rem;
    });
    setWidth(`${Math.max(least, ...words)}rem`);
  }, [least]);
  // After every render (an entry may bring a longer word), and when the list is shown or its font arrives.
  useLayoutEffect(measure);
  useLayoutEffect(() => {
    void document.fonts?.ready.then(measure);
    if (typeof ResizeObserver === 'undefined' || !ref.current) return;
    const resized = new ResizeObserver(measure);
    resized.observe(ref.current);
    return () => resized.disconnect();
  }, [measure]);
  return [ref, width] as const;
}
