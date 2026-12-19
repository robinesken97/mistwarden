// Added for Mistwarden on 2026-12-19.
// ============================================
// DiceFold: a roll of many dice folded to one line, "[d6] 40 dice" and a chevron, its boxes a tap away (Robin 19.12., B4 "B ist gut,
// nur schöner formatieren mit Würfelicon"). Shared by the dice panel's DiceResult, the sheet's roll log (it renders DiceResult) and the
// target-pick dev log, so a giant roll folds the same way in every log; the sums per type stand in the right column.
// ============================================

import { useState, type ReactNode } from 'react';
import { ChevronDown, Dices } from 'lucide-react';
import { DieIcon } from './DieButton';
import IconButton from './IconButton';
import type { DieFace } from '@/utils/rollFormula';
import { cn } from '@/utils/cn';

/** A roll of more dice than this folds (r14a [C]: 12 boxes are two rows in a 24 rem rail; Disintegrate's 10 stay open, Meteor Swarm's 40 fold). */
export const FOLD_AT = 12;

/** The die symbol on the cap band of the 14 px words (the formula's own, DiceResult Formula). */
const ON_CAPS_14 = 'inline-block [vertical-align:calc(.35em-.4375rem)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-.4375rem)]';

/**
 * "[d6] 40 dice" (14/20 muted, the die the roll is made of, the plain dice for mixed dice) and the chevron that opens the boxes; open, the
 * boxes (`children`) take a line of their own under it, --row-l2 of ink apart. The chevron's 44 px hit area overhangs the line whole (its
 * margins take it out of the line's height), so the line is as tall as its words' capitals and keeps --row-l2 of ink to the lines around it.
 */
export default function DiceFold({ count, face, children }: { count: number; face: DieFace | null; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <span className="flex items-center gap-u4" data-dice-fold="">
        <span className="text-sm leading-5 text-ink-muted [text-box:trim-both_cap_alphabetic]">
          {face !== null ? <DieIcon face={face} size={14} className={cn('mr-1', ON_CAPS_14)} /> : <Dices aria-hidden="true" className={cn('mr-1 size-3.5 text-accent-ink', ON_CAPS_14)} />}
          {count} dice
        </span>
        <IconButton icon={ChevronDown} label={open ? 'Hide the dice' : 'Show the dice'} aria-expanded={open} ghost size="hit"
          className={cn('-my-5.5 [&_svg]:transition-transform', open && '[&_svg]:rotate-180')} onClick={() => setOpen((o) => !o)} />
      </span>
      {open && <div className="basis-full">{children}</div>}
    </>
  );
}
