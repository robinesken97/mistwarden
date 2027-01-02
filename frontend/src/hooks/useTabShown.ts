// Added for Mistwarden on 2027-01-01.
/**
 * Runs `run` each time a session tab comes on the screen, once it shows pressed. Heard of from the store, not read from it:
 * a panel that only reads its list again then has nothing to draw as its tab comes, and nothing as it goes.
 */

import { useEffect, useEffectEvent } from 'react';
import type { SessionTab } from '@/components/campaign/sessionTabs';
import { useGameStore } from '@/stores/gameStore';
import { afterPaint } from '@/utils/afterPaint';

type Shown = { sessionShown: boolean; sessionTab: SessionTab };
export const tabShown = (tab: SessionTab, s: Shown = useGameStore.getState()) => s.sessionShown && s.sessionTab === tab;

export function useTabShown(tab: SessionTab, run: () => void): void {
  const onShown = useEffectEvent(run);
  useEffect(() => {
    let takeBack: () => void = () => undefined;
    const stop = useGameStore.subscribe((s, was) => {
      if (!tabShown(tab, s) || tabShown(tab, was)) return;
      takeBack();
      takeBack = afterPaint(() => onShown());
    });
    return () => { stop(); takeBack(); };
  }, [tab]);
}
