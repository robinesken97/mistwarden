// Mistwarden, 2026-12-14: moved out of GmFogControls.tsx, for Fog's Reveal all and Terrain's Clear all alike.
import { useState } from 'react';
import { justShown, pressIsEarly } from '@/components/character-sheets/fifth-edition/components/justShown';

/**
 * A button asked twice: its first press turns it into Confirm?, a press elsewhere puts that back. A double tap is one
 * press (justShown.ts), so it never confirms, and nothing that moves under the finger afterwards takes its second tap.
 */
export function useAskTwice(run: () => void) {
  const [asking, setAsking] = useState(false);
  return {
    asking,
    press: () => {
      if (pressIsEarly()) return;
      justShown();
      if (!asking) { setAsking(true); return; }
      setAsking(false);
      run();
    },
    reset: () => setAsking(false),
  };
}
