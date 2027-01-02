// Added for Mistwarden on 2026-12-25.
// ============================================
// The place of the sheet's target bar (components/sheet/target/TargetBar.tsx) where the sheet does not show: at the foot of
// another tab's panel, or, with the panel folded, a card of its own over the tabs (DesktopTable). The sheet draws it there.
// A panel that lies over the map folds while targets are chosen and comes back with the bar's end.
// ============================================

import { useCallback, useEffect, useEffectEvent, useRef, type CSSProperties, type Ref } from 'react';
import { cn } from '@/utils/cn';
import { TARGET_BAR } from '@/components/campaign/map/useTargetTool';
import { useTableChrome } from '@/stores/tableChromeStore';
import { useTargets } from '@/stores/targetStore';

interface TargetPanel {
  open: boolean;
  /** The panel lies over the map: it makes room for the choice. */
  over: boolean;
  fold: () => void;
  /** Open again, as it was. */
  unfold: () => void;
}

/**
 * Folds the panel for a choice and opens it again when its bar goes (after a result: on its X), unless it was opened by hand
 * meanwhile. From the keyboard the focus goes to the bar and at the end back to the pressed row; a pointer leaves it where
 * it is. True while there is something for the bar to say.
 */
export function useTargetFold({ open, over, fold, unfold }: TargetPanel): boolean {
  const source = useTargets((s) => s.choice?.source ?? null);
  const up = useTargets((s) => s.choice !== null || s.result !== null || s.refusal !== null);
  const slot = useTableChrome((s) => s.targetFootSlot);
  const folded = useRef(false);
  const row = useRef<HTMLElement | null>(null);

  const begin = useEffectEvent(() => {
    const at = document.activeElement;
    if (at instanceof HTMLElement && at.matches(':focus-visible') && !at.closest(`[${TARGET_BAR}]`)) row.current = at;
    if (over && open) {
      folded.current = true;
      fold();
    }
  });
  useEffect(() => { if (source) begin(); }, [source]);
  // The bar moves as the panel folds, so it takes the focus where it then stands.
  useEffect(() => {
    if (source && row.current) document.querySelector<HTMLElement>(`[${TARGET_BAR}]:not([inert] *)`)?.focus({ preventScroll: true });
  }, [source, open, slot]);

  const end = useEffectEvent(() => {
    const again = folded.current && !open;
    folded.current = false;
    if (again) unfold();
  });
  useEffect(() => { if (open) folded.current = false; }, [open]);
  useEffect(() => { if (!up) end(); }, [up]);
  // Once the row can be reached again: at the choice's end, with a folded panel when that is back.
  useEffect(() => {
    const back = row.current;
    if (source || !back || !back.isConnected || back.closest('[inert]')) return;
    row.current = null;
    back.focus({ preventScroll: true });
  }, [source, up, open]);
  return up;
}

export default function TargetFoot({ className, style, ref }: { className?: string; style?: CSSProperties; ref?: Ref<HTMLDivElement> }) {
  const slot = useCallback((el: HTMLDivElement | null) => {
    if (el) useTableChrome.setState({ targetFootSlot: el });
    return () => useTableChrome.setState((s) => (s.targetFootSlot === el ? { targetFootSlot: null } : s));
  }, []);
  // Nothing in it (a creature's bar stands in its block): no edge and no card of its own.
  // The place has its own top edge: the bar's line under it would make two.
  return <div ref={ref} style={style} className={cn('[&:has(>div:only-child:empty)]:hidden [&_[data-target-bar]>:first-child]:border-t-0', className)}><div ref={slot} /></div>;
}
