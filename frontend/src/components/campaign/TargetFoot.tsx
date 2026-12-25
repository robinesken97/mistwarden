// Added for Mistwarden on 2026-12-25.
// ============================================
// The bar of a choice of targets where the character sheet does not show: at the foot of another tab's panel, or, with the
// panel folded, a card of its own over the tabs (DesktopTable). A panel that lies over the map folds while targets are
// chosen and comes back with the bar's end.
// ============================================

import { useEffect, useEffectEvent, useRef, type CSSProperties, type Ref } from 'react';
import { TARGET_BAR } from '@/components/campaign/map/useTargetTool';
import TargetBarStandIn from '@/components/campaign/TargetBarStandIn';
import { useTargets } from '@/stores/targetStore';
import { cn } from '@/utils/cn';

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
    if (source && row.current) document.querySelector<HTMLElement>(`[${TARGET_BAR}]`)?.focus({ preventScroll: true });
  }, [source, open]);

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

/** The place of the bar; the bar itself is one component, the same in the sheet's foot. */
export default function TargetFoot({ className, style, ref }: { className?: string; style?: CSSProperties; ref?: Ref<HTMLDivElement> }) {
  return (
    <div ref={ref} {...{ [TARGET_BAR]: '' }} role="group" aria-label="Target" tabIndex={-1} style={style} className={cn('focus:outline-hidden', className)}>
      <TargetBarStandIn />
    </div>
  );
}
