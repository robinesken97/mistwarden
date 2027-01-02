// Added for Mistwarden on 2027-01-01.
/**
 * A tab shows that it was pressed before its content is drawn: the bar takes the value itself, the content
 * `useAfterPaint(value)`, which is the old one until the frame with the pressed tab is on the screen, and the new one
 * right after. React's useDeferredValue does the same with a render that stops every 5 ms, and the browser draws in
 * each of those gaps: on a slow tablet a long list then took three times as long to come.
 */

import { useCallback, useLayoutEffect, useState } from 'react';
import { afterPaint } from '@/utils/afterPaint';

export function useAfterPaint<T>(value: T): T {
  const [shown, setShown] = useState(value);
  useLayoutEffect(() => {
    if (Object.is(shown, value)) return undefined;
    return afterPaint(() => setShown(() => value));
  }, [shown, value]);
  return shown;
}

/**
 * The same from the press itself, where what it does draws the pressed control anew only with much else: `[shown, press]`,
 * where `press(next, run)` shows `next` at once and runs `run` once that is on the screen. From then on `shown` is `rest`
 * again: what `run` changed says it. A press that waits is run even if its control goes.
 */
export function useShowsFirst<T>(rest: T): [T, (next: T, run: () => void) => void] {
  const [shown, setShown] = useState(rest);
  const press = useCallback((next: T, run: () => void) => {
    setShown(() => next);
    afterPaint(() => { setShown(() => rest); run(); });
  }, [rest]);
  return [shown, press];
}
