// Added for Mistwarden on 2026-12-23.
// A press meant for one prompt card must never hit another: when a card arrives, leaves or unfolds, the stack over the map moves
// under the finger, so for a moment no press on its cards counts. The buttons look as ever. The idea of the sheet's justShown.ts,
// with the stack's own clock and time; the two can become one later.

import type { SyntheticEvent } from 'react';

/** How long, in ms. An object, so tests that press faster than a hand can turn it off (src/test/setup.ts). */
export const stackSettle = { ms: 500 };
let movedAt = 0;
export const stackMoved = () => { movedAt = Date.now(); };

/** For onClickCapture on a card: a press this soon after the stack moved is none. */
export const holdPressAfterMove = (e: SyntheticEvent) => {
  const since = Date.now() - movedAt;
  // Below zero the clock was set back: hold nothing then.
  if (since < 0 || since >= stackSettle.ms) return;
  e.preventDefault();
  e.stopPropagation();
};
