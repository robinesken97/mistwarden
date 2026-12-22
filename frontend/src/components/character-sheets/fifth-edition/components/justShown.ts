// Added for Mistwarden on 2026-12-22.
// What has just appeared takes no press: a double tap's second tap would land on it, and a touch screen reports `detail` 1 for both
// taps. The cast window says when what it shows changes and when it goes (CastPopover), a cast that goes at once says so itself.

import type { SyntheticEvent } from 'react';

/** How long, in ms. An object, so tests that press faster than a hand can turn it off (src/test/setup.ts). */
export const settle = { ms: 350 };
let shownAt = 0;
export const justShown = () => { shownAt = Date.now(); };

/** For onClickCapture: a press this soon after is none, whatever made it. */
export const holdEarlyPress = (e: SyntheticEvent) => {
  const since = Date.now() - shownAt;
  // Below zero the clock was set back: hold nothing then.
  if (since < 0 || since >= settle.ms) return;
  e.preventDefault();
  e.stopPropagation();
};
