// Added for Mistwarden on 2026-12-20.
// ============================================
// What a d20 test is made of, shown where a mouse rests on it (Robin 20.12.): the styled tooltip (rules §4) with the same parts, in the
// same one-line order, as the attack rows and the roll menu (RollWorkingsView). It replaces the browser's plain title on an ability, a save,
// a skill and initiative. A touch screen gets none: a press and hold opens the roll menu, which has the parts.
// ============================================

import { useLayoutEffect, useRef, useState } from 'react';
import FloatingLayer from '@/components/ui/FloatingLayer';
import { TOOLTIP_BUBBLE } from '@/components/ui/Tooltip';
import { cn } from '@/utils/cn';
import { RollWorkingsView, type RollWorkings } from './RollWorkings';

/** Over `anchor`, or under it where there is no room above; 16 px from the window's edges. */
export function RollPartsTip({ anchor, workings, hint }: { anchor: HTMLElement; workings: RollWorkings; hint?: string }) {
  const bubble = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = bubble.current;
    if (!el) return;
    const a = anchor.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    const left = Math.min(Math.max(16, a.left + a.width / 2 - b.width / 2), window.innerWidth - 16 - b.width);
    const top = a.top - b.height - 6 < 8 ? a.bottom + 6 : a.top - b.height - 6;
    setAt({ left, top });
  }, [anchor, workings]);
  return (
    <FloatingLayer>
      <div ref={bubble} role="tooltip" data-roll-parts-tip style={{ position: 'fixed', left: at?.left ?? 0, top: at?.top ?? 0, visibility: at ? 'visible' : 'hidden' }}
        className={cn(TOOLTIP_BUBBLE, 'pointer-events-none z-70 flex w-max max-w-[min(26rem,calc(100vw-2rem))] flex-col gap-2 [&_.parts-line]:text-[13px]')}>
        <RollWorkingsView workings={workings} />
        {hint && <p className="text-ink-muted">{hint}</p>}
      </div>
    </FloatingLayer>
  );
}
