// Added for Mistwarden on 2026-12-22.
// ============================================
// DiceTerm: the one way dice are written (rules §5 "Dice terms"): the count and the modifier bold in ink, "d8" quieter, the
// damage type's symbol directly behind the dice it belongs to, its word in the tooltip; with a source, that stands under its
// dice. "1d8 + 3 [slashing] + 3d8 [radiant]". No die symbol before a term.
// ============================================

import { Fragment, type CSSProperties, type ReactNode } from 'react';
import { cn } from '@/utils/cn';
import { formatFormula } from '@/utils/rollFormula';
import { readDamageType } from '@/utils/rules/effects/res';
import DamageTypeIcon, { damageTypeName } from './DamageTypeIcon';
import Tooltip from './Tooltip';

export interface DiceGroup {
  /** "1d8+3", "+1d4", a fixed "5". */
  expression: string;
  /** The damage type; one the app does not know stays a word. */
  type?: string | null;
  /** Where the dice come from, under them ("Longsword"). */
  source?: string;
}

const CAP = '[text-box:trim-both_cap_alphabetic]';
// The symbol's middle on the capitals' (`--half` is half its height).
const ON_CAPS = 'inline-block [vertical-align:calc(.35em-var(--half))] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-var(--half))]';

interface DiceTermProps {
  groups: readonly DiceGroup[];
  /** The damage symbol: 14 in 14 px text, 18 in a row and in 16 px text, 20 in a roll headline and over its source (the default there). */
  size?: number;
  /** The symbol says its word on a tap. Off inside a button or a row that opens: a hover still names it. */
  tap?: boolean;
  /** With sources: a word beside the last term ("critical"). */
  after?: ReactNode;
  className?: string;
}

export default function DiceTerm({ groups, size, tap = true, after, className }: DiceTermProps) {
  const stacked = groups.some((g) => g.source);
  const px = size ?? (stacked ? 20 : 14);
  // At 20 the sketch `wuerfel-text` A: 6 px to the symbol (else 4), 14 round the plus and its side bearings (else 10).
  const big = px === 20;
  return (
    <span data-dice-term="" className={cn('lining-nums proportional-nums', stacked && 'flex flex-wrap items-start gap-x-3.5 gap-y-4', className)}>
      {groups.map((g, i) => {
        const type = readDamageType(g.type);
        const term = (
          <span className={cn('whitespace-nowrap', stacked && CAP)}>
            {formatFormula(g.expression).split(/(d\d+)/i).map((s, k) => s && <span key={k} className={k % 2 ? 'font-medium text-ink-secondary' : 'font-bold text-ink'}>{s}</span>)}
            {type
              ? (
                <span className={cn(ON_CAPS, big ? 'ml-1.5' : 'ml-1')} style={{ '--half': `${px / 32}rem` } as CSSProperties}>
                  <Tooltip content={damageTypeName(type)} tap={tap}>
                    <span role="img" aria-label={damageTypeName(type)}><DamageTypeIcon type={type} size={px} /></span>
                  </Tooltip>
                </span>
              )
              : g.type && <span className="font-medium text-ink-secondary"> {g.type}</span>}
          </span>
        );
        if (!stacked) {
          return (
            <Fragment key={i}>
              {/* In a line the group wraps after the plus: a space, not a margin, which would move on and indent the next line. The margin and the symbol's side air, and the space after, are the same ink: 12 px, at 20 px 16. */}
              {i > 0 && <span className={cn('font-medium text-ink-muted', big ? 'ml-3.5 [word-spacing:.52em]' : 'ml-2.5 [word-spacing:.35em]')}>+ </span>}
              {term}
            </Fragment>
          );
        }
        // The plus has the same ink on both sides, also under a source longer than its dice, and wraps with them: a new line starts with dice.
        const plus = i < groups.length - 1;
        const tail = plus ? <span className={cn('font-medium text-ink-muted', CAP)}>+</span> : after;
        return (
          <span key={i} className={cn('grid justify-items-start gap-y-3', !!tail && 'grid-cols-[max-content_1fr]')}>
            {term}
            {/* In reading order the source comes before the plus: placed by row. */}
            {g.source && <span className={cn('col-span-full row-start-2 text-sm font-normal whitespace-nowrap text-ink-muted', CAP)}>{g.source}</span>}
            {tail && <span className={cn('col-start-2 row-start-1 flex', big ? 'ml-3.5' : 'ml-2.5', plus && 'justify-self-center')}>{tail}</span>}
          </span>
        );
      })}
    </span>
  );
}
