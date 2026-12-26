// Added for Mistwarden on 2026-12-22.
// What has just appeared takes no press: a double tap's second tap would land on it, and a touch screen reports `detail` 1 for both
// taps. The cast window says when what it shows changes and when it goes (CastPopover), a cast that goes at once says so itself.

import { useLayoutEffect, useRef, type SyntheticEvent } from 'react';

/** How long, in ms. An object, so tests that press faster than a hand can turn it off (src/test/setup.ts). */
export const settle = { ms: 350 };
let shownAt = 0;
export const justShown = () => { shownAt = Date.now(); };

/** Buttons that a counted value rearranges have just appeared once the server's answer changes it. */
export function useJustShownOn(value: unknown): void {
  const was = useRef(value);
  useLayoutEffect(() => {
    if (was.current === value) return;
    was.current = value;
    justShown();
  }, [value]);
}

/** Whether a press now comes too soon after; for a menu or picker whose pick has no event. */
export const pressIsEarly = () => {
  const since = Date.now() - shownAt;
  // Below zero the clock was set back: hold nothing then.
  return since >= 0 && since < settle.ms;
};

/** For onClickCapture: a press this soon after is none, whatever made it. */
export const holdEarlyPress = (e: SyntheticEvent) => {
  if (!pressIsEarly()) return;
  e.preventDefault();
  e.stopPropagation();
};
