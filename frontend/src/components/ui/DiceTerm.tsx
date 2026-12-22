// Added for Mistwarden on 2026-12-22.
// ============================================
// DiceTerm: the one way dice are written (rules §5 "Dice terms"): the count and the modifier bold in ink, "d8" quieter, the
// damage type's symbol directly behind the dice it belongs to, its word in the tooltip; with a source, that stands under its
// dice. "1d8 + 3 [slashing] + 3d8 [radiant]". No die symbol before a term.
// ============================================

import { Fragment, type CSSProperties } from 'react';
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

/** The text form, for an accessible name: "1d8 + 3 slashing + 3d8 radiant". */
export const diceTermText = (groups: readonly DiceGroup[]) => groups
  .map((g) => [formatFormula(g.expression), g.type?.toLowerCase(), g.source && `(${g.source})`].filter(Boolean).join(' '))
  .join(' + ');

const CAP = '[text-box:trim-both_cap_alphabetic]';
// 4 px after the figure, the symbol's middle on the capitals' (`--half` is half its height).
const ON_CAPS = 'ml-1 inline-block [vertical-align:calc(.35em-var(--half))] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-var(--half))]';

interface DiceTermProps {
  groups: readonly DiceGroup[];
  /** The damage symbol: 14 in a line of text, 18 in a row's second line. */
  size?: number;
  /** The symbol says its word on a tap. Off inside a button or a row that opens: a hover still names it. */
  tap?: boolean;
  className?: string;
}

export default function DiceTerm({ groups, size = 14, tap = true, className }: DiceTermProps) {
  const stacked = groups.some((g) => g.source);
  return (
    <span data-dice-term="" className={cn('lining-nums tabular-nums', stacked && 'flex flex-wrap items-start gap-x-3 gap-y-4', className)}>
      {groups.map((g, i) => {
        const type = readDamageType(g.type);
        const term = (
          <span className={cn('whitespace-nowrap', stacked && CAP)}>
            {formatFormula(g.expression).split(/(d\d+)/i).map((s, k) => s && <span key={k} className={k % 2 ? 'font-medium text-ink-secondary' : 'font-bold text-ink'}>{s}</span>)}
            {type
              ? (
                <span className={ON_CAPS} style={{ '--half': `${size / 32}rem` } as CSSProperties}>
                  <Tooltip content={damageTypeName(type)} tap={tap}>
                    <span role="img" aria-label={damageTypeName(type)}><DamageTypeIcon type={type} size={size} /></span>
                  </Tooltip>
                </span>
              )
              : g.type && <span className="font-medium text-ink-secondary"> {g.type}</span>}
          </span>
        );
        return (
          <Fragment key={i}>
            {i > 0 && (stacked ? <span className={cn('font-bold text-ink', CAP)}>+</span> : <><span className="mx-3 font-bold text-ink">+</span><wbr /></>)}
            {g.source ? <span className="flex flex-col items-start gap-3">{term}<span className={cn('text-sm font-normal whitespace-nowrap text-ink-muted', CAP)}>{g.source}</span></span> : term}
          </Fragment>
        );
      })}
    </span>
  );
}
