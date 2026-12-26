// Added for Mistwarden on 2026-12-25.
// The target bar of a creature without a sheet: the sheet's own (sheet/target/TargetBar.tsx), at the foot of its block or
// card (CreatureFoot), else where the table has a place for it (TargetFoot). Mounted apart from the block, so a choice
// stands while the block is folded or closed.

import { useCallback } from 'react';
import TargetBar from '@/components/sheet/target/TargetBar';
import { useGameStore } from '@/stores/gameStore';
import { useTableChrome } from '@/stores/tableChromeStore';
import { barOf, useTargets } from '@/stores/targetStore';

export function CreatureFoot({ tokenId }: { tokenId: string }) {
  const mine = useTargets((t) => barOf(t) === tokenId);
  const slot = useCallback((el: HTMLDivElement | null) => {
    if (el) useTableChrome.setState({ creatureFoot: el });
    return () => useTableChrome.setState((s) => (s.creatureFoot === el ? { creatureFoot: null } : s));
  }, []);
  return mine ? <div ref={slot} data-creature-foot="" className="sticky bottom-0 z-20 shrink-0" /> : null;
}

/** Whether a creature's bar is the one that speaks. */
export function useCreatureBar(): string | undefined {
  const owner = useTargets(barOf);
  const token = useGameStore((s) => !!owner && !!s.tokens[owner]);
  return token ? owner : undefined;
}

export default function CreatureBar() {
  const owner = useCreatureBar();
  return owner ? <TargetBar key={owner} tokenId={owner} /> : null;
}
