// Added for Mistwarden on 2027-01-01.
/**
 * A row of a long list that comes a few frames after the first ones: what the screen holds is drawn at once, and the rest
 * follows a few rows a frame, instead of all of it in one stretch that holds the page up. Around each row, by its own
 * key, so a row keeps its state however the list is sorted or filtered. Once there it stays.
 */

import { useLayoutEffect, useState, type ReactNode } from 'react';
import { afterPaint, paint } from '@/utils/afterPaint';

/** More rows than any screen shows of a list at once, and how many a frame takes. */
const FIRST = 12;
const A_FRAME = 6;

/** `index`: the row's place in the whole list as it first appears. `children` as a function: nothing of the row is worked out before it comes. */
export default function Later({ index, children }: { index: number; children: ReactNode | (() => ReactNode) }) {
  const [turns] = useState(() => (paint.waits && index >= FIRST ? Math.floor((index - FIRST) / A_FRAME) + 1 : 0));
  const [due, setDue] = useState(turns === 0);
  useLayoutEffect(() => {
    if (turns === 0) return undefined;
    let left = turns;
    let off: () => void = () => undefined;
    const wait = () => { off = afterPaint(() => { left -= 1; if (left > 0) wait(); else setDue(true); }); };
    wait();
    return () => off();
  }, [turns]);
  if (!due) return null;
  return typeof children === 'function' ? children() : children;
}
