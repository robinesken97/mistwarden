// Added for Mistwarden on 2026-12-14.
// ============================================
// RollEntry: one roll as the approved roll block draws it (heal-chip mock
// `.rhero`, SheetRollPopup): the die that rolls it (DieButton, 44 px) left of
// the formula in 20/24 bold, a muted word after it ("at 2nd level"), a 14/20
// line under it, 12 px of ink below the formula's baseline. A formula without dice (a flat heal, "70") has no die: its slot
// stays empty and the text keeps its column. A fixed damage ("5") of a known type
// takes the same square with its damage symbol in place of the die. Without `onRoll` the die only shows.
// ============================================

import type { ReactNode } from 'react';
import { dieForExpression } from '@/utils/rollFormula';
import { cn } from '@/utils/cn';
import { readDamageType } from '@/utils/rules/effects/res';
import type { DamageType } from '@/utils/rules/effects/model';
import { DieButton } from './DieButton';
import DiceTerm, { type DiceGroup } from './DiceTerm';
import DamageTypeIcon, { damageTypeName } from './DamageTypeIcon';
import Tooltip from './Tooltip';

const CAP = '[text-box:trim-both_cap_alphabetic]';

export interface RollEntryProps {
  /** What picks the die: the roll's formula with its dice ("2d8+7"). */
  expression: string;
  /** The formula as shown ("2d8 +7"). */
  headline: string;
  /** The formula's dice each with its damage type, where it has several; else `headline` with `damageType`. */
  dice?: readonly DiceGroup[];
  /** A muted word after the formula ("at 2nd level"), or a symbol (healing's heart). */
  at?: ReactNode;
  /** The die's accessible name. */
  label: string;
  onRoll?: () => void;
  /** Attributes the caller's roll path marks its controls with (the sheet's `data-sheet-roll`). */
  dieAttrs?: Record<string, string>;
  /** The line under the formula. */
  children?: ReactNode;
  /** With advantage or disadvantage: two d20 on the die (DieButton `mode`, the roll popup, mock ctx 8). */
  mode?: 'adv' | 'dis';
  /** Not a roll (a spell's target count): this symbol in the die's 44 px frame, shown only, instead of the die. */
  symbol?: ReactNode;
  /** The damage type of a fixed damage ("5"): its symbol fills the square where a die would stand, so the flat number rolls too. */
  damageType?: DamageType | null;
  /** Instead of the die's 44 px column, where the entry has to stand on another block's lines. */
  className?: string;
}

export default function RollEntry({ expression, headline, dice, at, label, onRoll, dieAttrs, children, mode, symbol, damageType, className }: RollEntryProps) {
  const hasDie = dieForExpression(expression) !== null;
  const groups = dice ?? [{ expression: headline, type: damageType }];
  // A fixed damage has its symbol in the die's square: not behind the figure again.
  const written = hasDie ? groups : groups.map((g) => (damageType && readDamageType(g.type) === damageType ? { ...g, type: null } : g));
  // Dice with their sources stand in two lines: the word goes beside the last term, in a box as high as the formula's capitals.
  const stacked = written.some((g) => g.source);
  const word = at && <span className={cn('text-[13px] font-normal text-ink-muted', CAP)}>{at}</span>;
  const text = (
    <div className="min-w-0">
      {/* The formula and the muted word share the middle of their capitals (rules 3, parts of different sizes), each trimmed to its caps, so the line is as tall as the capitals. */}
      <div className="flex items-center gap-x-1.5 text-xl leading-6 font-bold text-ink lining-nums tabular-nums">
        <span className={CAP}><DiceTerm groups={written} size={20} after={stacked && word && <span className="flex h-[1cap] items-center">{word}</span>} /></span>{!stacked && word}
      </div>
      {/* The line under it starts 12 px of ink below the formula's baseline and ends on its last baseline (rules 1, describing text); a block of parts inside trims itself, a flex row would not. */}
      {children && <div className={cn('mt-3 text-sm leading-5 text-ink-secondary', CAP)}>{children}</div>}
    </div>
  );
  if (symbol) {
    return (
      <div className="grid grid-cols-[2.75rem_minmax(0,1fr)] items-center gap-x-3">
        <span aria-hidden="true" className="inline-grid size-11 shrink-0 place-items-center rounded-xl bg-accent/15 text-accent-ink ring-1 ring-inset ring-accent/45">{symbol}</span>
        {text}
      </div>
    );
  }
  return (
    <div className={cn('grid items-center gap-x-3', className ?? 'grid-cols-[2.75rem_minmax(0,1fr)]')}>
      {hasDie || damageType
        ? <DieButton expression={expression} mode={mode} aria-label={label} disabled={!onRoll} onClick={onRoll} className="disabled:cursor-default disabled:hover:bg-accent/15" symbol={damageType ? <Tooltip content={damageTypeName(damageType)} tap={false}><span><DamageTypeIcon type={damageType} size={24} /></span></Tooltip> : undefined} {...dieAttrs} />
        : <span aria-hidden />}
      {text}
    </div>
  );
}
