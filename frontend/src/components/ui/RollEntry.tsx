// Added for Mistwarden on 2026-12-14.
// ============================================
// RollEntry: one roll as the approved roll block draws it (heal-chip mock
// `.rhero`, SheetRollPopup): the die that rolls it (DieButton, 44 px) left of
// the formula in 20/24 bold, a muted word after it ("at 2nd level"), a 14/20
// line under it. A formula without dice (a flat heal, "70") has no die: its slot
// stays empty and the text keeps its column. Without `onRoll` the die only shows.
// ============================================

import type { ReactNode } from 'react';
import { dieForExpression } from '@/utils/rollFormula';
import { DieButton } from './DieButton';

export interface RollEntryProps {
  /** What picks the die: the roll's formula with its dice ("2d8+7"). */
  expression: string;
  /** The formula as shown ("2d8 +7"). */
  headline: string;
  /** A muted word after the formula: "at 2nd level". */
  at?: string;
  /** The die's accessible name. */
  label: string;
  onRoll?: () => void;
  /** Attributes the caller's roll path marks its controls with (the sheet's `data-sheet-roll`). */
  dieAttrs?: Record<string, string>;
  /** The line under the formula. */
  children?: ReactNode;
  /** With advantage or disadvantage: two d20 on the die (DieButton `mode`, the roll popup, mock ctx 8). */
  mode?: 'adv' | 'dis';
}

export default function RollEntry({ expression, headline, at, label, onRoll, dieAttrs, children, mode }: RollEntryProps) {
  const text = (
    <div className="min-w-0">
      <div className="text-xl leading-6 font-bold text-ink lining-nums tabular-nums">
        {headline}{at && <span className="ml-1.5 text-[13px] font-normal text-ink-muted">{at}</span>}
      </div>
      {children && <div className="text-sm leading-5 text-ink-secondary">{children}</div>}
    </div>
  );
  const hasDie = dieForExpression(expression) !== null;
  return (
    <div className="grid grid-cols-[2.75rem_minmax(0,1fr)] items-center gap-x-3">
      {hasDie ? <DieButton expression={expression} mode={mode} aria-label={label} disabled={!onRoll} onClick={onRoll} className="disabled:cursor-default" {...dieAttrs} /> : <span aria-hidden />}
      {text}
    </div>
  );
}
