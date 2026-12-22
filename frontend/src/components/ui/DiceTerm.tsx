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
// 4 px after the figure, the symbol's middle on the capitals' (`--half` is half its height).
const ON_CAPS = 'ml-1 inline-block [vertical-align:calc(.35em-var(--half))] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-var(--half))]';

interface DiceTermProps {
  groups: readonly DiceGroup[];
  /** The damage symbol: 14 in a line of text, 18 in a row, a headline and over its source (the default there). */
  size?: number;
  /** The symbol says its word on a tap. Off inside a button or a row that opens: a hover still names it. */
  tap?: boolean;
  /** With sources: a word beside the last term ("critical"). */
  after?: ReactNode;
  className?: string;
}

export default function DiceTerm({ groups, size, tap = true, after, className }: DiceTermProps) {
  const stacked = groups.some((g) => g.source);
  const px = size ?? (stacked ? 18 : 14);
  return (
    <span data-dice-term="" className={cn('lining-nums tabular-nums', stacked && 'flex flex-wrap items-start gap-x-2.5 gap-y-4', className)}>
      {groups.map((g, i) => {
        const type = readDamageType(g.type);
        const term = (
          <span className={cn('whitespace-nowrap', stacked && CAP)}>
            {formatFormula(g.expression).split(/(d\d+)/i).map((s, k) => s && <span key={k} className={k % 2 ? 'font-medium text-ink-secondary' : 'font-bold text-ink'}>{s}</span>)}
            {type
              ? (
                <span className={ON_CAPS} style={{ '--half': `${px / 32}rem` } as CSSProperties}>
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
              {/* In a line the group wraps after the plus: a space, not a margin, which would move on and indent the next line. 10 px and the symbol's side air are 12 of ink. */}
              {i > 0 && <span className="ml-2.5 font-normal text-ink-secondary [word-spacing:.35em]">+ </span>}
              {term}
            </Fragment>
          );
        }
        // The plus stands right after its dice (12 px of ink, as in a line), however long the source under them, and wraps with them: a new line starts with dice.
        const tail = i < groups.length - 1 ? <span className={cn('font-normal text-ink-secondary', CAP)}>+</span> : after;
        return (
          <span key={i} className={cn('grid justify-items-start gap-y-3', !!tail && 'grid-cols-[max-content_1fr]')}>
            {term}
            {/* In reading order the source comes before the plus: placed by row. */}
            {g.source && <span className={cn('col-span-full row-start-2 text-sm font-normal whitespace-nowrap text-ink-muted', CAP)}>{g.source}</span>}
            {tail && <span className="col-start-2 row-start-1 ml-2.5 flex">{tail}</span>}
          </span>
        );
      })}
    </span>
  );
}
