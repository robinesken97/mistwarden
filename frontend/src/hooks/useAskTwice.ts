// Mistwarden, 2026-12-14: moved out of GmFogControls.tsx, for Fog's Reveal all and Terrain's Clear all alike.
import { useState } from 'react';

/** A button asked twice: its first press turns it into Confirm?, a press elsewhere puts that back. */
export function useAskTwice(run: () => void) {
  const [asking, setAsking] = useState(false);
  return {
    asking,
    press: () => {
      if (!asking) { setAsking(true); return; }
      setAsking(false);
      run();
    },
    reset: () => setAsking(false),
  };
}
