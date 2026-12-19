// Added for Mistwarden on 2026-12-19.
// ============================================
// OnLine: a value on its column's own line (rules §2 value columns), moved here from the target-pick dev page (round 13d) so the
// dice log, the sheet's roll log and the dev pages centre their figures with one implementation.
// ============================================

import type { CSSProperties, ReactNode } from 'react';
import { cn } from '@/utils/cn';

/**
 * A value on its column's own line (Robin 18.12., 05ck: centred on the text, not on symbol and text; for every value column): the value
 * centred in a box as wide as the column's widest value, the box centred in the column, the symbol in a fixed slot left of the box, so
 * every row of a list has its values on one x and its symbols on one x. Numbers size the box themselves (a minimum width in ch); words pass the column's other words as `widest`, laid in the same box unseen. `slot`: the symbol and its gap; the slot never
 * leaves the column, a value too wide to stay centred beside it moves right instead (a long condition, "Incapacitated").
 * The column must be at least the box plus the slot on BOTH sides for the value to sit on its middle; narrower, the value moves right.
 * `end` (a row's last column, Robin 19.12., A4): the box flush on the column's right edge, the slot left of it, no mirrored slot on the right.
 * `after`: marks in the slot RIGHT of the box (the damage column's half and defense marks, r14a), the value still on the column's middle.
 */
export default function OnLine({ symbol, after, slot, widest = [], end = false, className, children }: { symbol?: ReactNode; after?: ReactNode; slot: string; widest?: ReactNode[]; end?: boolean; /** E.g. a narrow container's own columns. */ className?: string; children: ReactNode }) {
  return (
    <span className={cn('grid w-full grid-cols-(--on-line) items-center', className)} style={{ '--on-line': `minmax(${slot},1fr) auto${end ? '' : ` minmax(${after ? slot : '0'},1fr)`}` } as CSSProperties}>
      <span aria-hidden="true" className="flex justify-end">{symbol}</span>
      <span className="grid justify-items-center">
        <span className="col-start-1 row-start-1 flex">{children}</span>
        {widest.map((w, i) => <span key={i} aria-hidden="true" className="invisible col-start-1 row-start-1 flex h-0 overflow-hidden">{w}</span>)}
      </span>
      {!end && <span className="flex">{after}</span>}
    </span>
  );
}
