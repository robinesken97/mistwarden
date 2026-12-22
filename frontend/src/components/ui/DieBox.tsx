// Added for Mistwarden on 2026-12-19.
// ============================================
// DieBox: one rolled die as a box of the dice log (rules §6: 20 px high, the digits 16 px), shared by the dice panel's DiceResult, the sheet's
// roll log (it renders DiceResult) and the target-pick dev page, so the box has one size in every log.
// ============================================

import { Children, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/utils/cn';

// Centred on the digits' cap band (rules §3), not on the line box: the line box put the digits 0.8 px high in Chromium.
const CAP = '[text-box:trim-both_cap_alphabetic]';

/** The border is the caller's: a plain box takes `border border-ink/20`, a marked one (a kept die, a critical) its own `border-2` colour (cn does not merge classes). */
export default function DieBox({ className, style, children }: { className?: string; /** A size of its own, where it stands in for a drawn die (RolledDie). */ style?: CSSProperties; children: ReactNode }) {
  return <span style={style} className={cn('inline-flex h-5 min-w-5 items-center justify-center rounded-md bg-fill px-u4 font-mono text-base lining-nums text-ink', className)}><span className={CAP}>{children}</span></span>;
}

/**
 * A row of boxes that wraps: 16 px between the rows' frames (rules §6, the frames count as ink), and never one box alone on the last row
 * (r14a2): the last two boxes are kept together, so a row that would leave one wraps two.
 */
export function DieRow({ className, children }: { className?: string; children: ReactNode }) {
  const boxes = Children.toArray(children);
  return (
    <span data-die-row="" className={cn('flex flex-wrap items-center gap-x-u4 gap-y-u16', className)}>
      {boxes.slice(0, -2)}
      {boxes.length > 0 && <span className="flex items-center gap-x-u4">{boxes.slice(-2)}</span>}
    </span>
  );
}
