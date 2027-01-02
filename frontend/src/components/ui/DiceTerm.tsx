// Added for Mistwarden on 2026-12-22.
// ============================================
// DiceTerm: the one way dice are written (rules §5 "Dice terms"): the count and the modifier bold in ink, "d8" quieter, the
// damage type's symbol directly behind the dice it belongs to, its word in the tooltip; with a source, that stands under its
// dice. "1d8 + 3 [slashing] + 3d8 [radiant]". No die symbol before a term, but in a reading text (RuleText).
// ============================================

import { Fragment, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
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
  /** A symbol where the damage type's stands, for dice that have none: an effect's own (Bless). */
  symbol?: ReactNode;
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
  /** The space before a modifier is the font's own, as the log's sketch `log-a6` draws it (`wuerfel-text` has 4 px). */
  fontSpace?: boolean;
  /** A formula too long for its column wraps between its terms, never inside one (the log's middle column). */
  wrap?: boolean;
}

export default function DiceTerm({ groups, size, tap = true, after, className, fontSpace, wrap }: DiceTermProps) {
  const stacked = groups.some((g) => g.source);
  const px = size ?? (stacked ? 20 : 14);
  // At 20 the sketch `wuerfel-text` A: 6 px to the symbol (else 4), 14 round the plus and its side bearings (else 10).
  const big = px === 20;
  const root = useRef<HTMLSpanElement>(null);
  // A group that wraps takes the "+" before it along, so no line ends in one; only the layout says where a flex line broke.
  useLayoutEffect(() => {
    const el = root.current;
    if (!stacked || !el) return;
    const place = () => {
      const items = [...el.children] as HTMLElement[];
      items.forEach((item) => delete item.dataset.wrapped);
      items.forEach((item, i) => { if (i && item.offsetTop > items[i - 1].offsetTop) item.dataset.wrapped = ''; });
    };
    place();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(place);
    watch.observe(el);
    return () => watch.disconnect();
  });
  return (
    // Several groups in a line wrap between them, also inside a row or cell that does not wrap.
    <span ref={root} data-dice-term="" className={cn('lining-nums proportional-nums', wrap && 'text-center leading-6', stacked ? 'flex flex-wrap items-start gap-x-3.5 gap-y-4' : groups.length > 1 && 'whitespace-normal', className)}>
      {groups.map((g, i) => {
        const type = readDamageType(g.type);
        const text = formatFormula(g.expression).replace(/ - /g, ' − ');
        const parts = (chunk: string) => chunk.split(/(d\d+)/i).map((s, k) => s && (
          <span key={k} className={k % 2 ? 'font-medium text-ink-secondary' : 'font-bold text-ink'}>
            {/* The space before a modifier is the sketch's 4 px in every font, unless `fontSpace`; copied text keeps it. */}
            {!fontSpace && s.startsWith(' ') ? <><span className="inline-block w-0 whitespace-pre"> </span><span className="ml-1">{s.slice(1)}</span></> : s}
          </span>
        ));
        // Each term keeps its sign, so a line never ends in one.
        const chunks = wrap ? text.split(/(?= [+−] )/) : [text];
        const term = (
          <span className={cn(chunks.length > 1 ? 'whitespace-normal' : 'whitespace-nowrap', stacked && CAP)}>
            {chunks.length > 1
              ? chunks.map((chunk, c) => <Fragment key={c}>{c > 0 && <wbr />}<span data-term="" className="whitespace-nowrap">{parts(chunk)}</span></Fragment>)
              : parts(text)}
            {type
              ? (
                <span className={cn(ON_CAPS, big ? 'ml-1.5' : 'ml-1')} style={{ '--half': `${px / 32}rem` } as CSSProperties}>
                  <Tooltip content={damageTypeName(type)} tap={tap}>
                    <span role="img" aria-label={damageTypeName(type)}><DamageTypeIcon type={type} size={px} /></span>
                  </Tooltip>
                </span>
              )
              : g.type ? <span className="font-medium text-ink-secondary"> {g.type}</span>
              : g.symbol && <span className={cn(ON_CAPS, big ? 'ml-1.5' : 'ml-1')} style={{ '--half': `${px / 32}rem` } as CSSProperties}>{g.symbol}</span>}
          </span>
        );
        if (!stacked) {
          return (
            <Fragment key={i}>
              {/* The line breaks at the space before the plus, which goes on with its dice. That space is the gap (10 px, at 20 px 14), not a
                  margin, which would indent the next line; with the symbol's side air it is the same ink as after the plus: 12 px, at 20 px 16. */}
              {i === 0 ? term : (
                <>
                  <span data-plus-gap="" className={big ? '[word-spacing:calc(.875rem-.276em)]' : '[word-spacing:calc(.625rem-.276em)]'}> </span>
                  <span className="whitespace-nowrap"><span data-plus-in="" className={cn('font-medium text-ink-muted', big ? '[word-spacing:.52em]' : '[word-spacing:.35em]')}>+ </span>{term}</span>
                </>
              )}
            </Fragment>
          );
        }
        // The plus has the same ink on both sides, also under a source longer than its dice. Where the next group wraps, its own plus shows instead.
        const plus = i < groups.length - 1;
        const tail = plus ? <span data-plus="" className={cn('font-medium text-ink-muted', CAP)}>+</span> : after;
        return (
          <span key={i} className="flex items-start [&:has(+[data-wrapped])_[data-plus]]:sr-only">
            {i > 0 && <span aria-hidden="true" data-lead="" className={cn("hidden font-medium text-ink-muted after:content-['+'] [[data-wrapped]>&]:block", big ? 'mr-3.5' : 'mr-2.5', CAP)} />}
            <span className={cn('grid justify-items-start gap-y-3', !!tail && 'grid-cols-[max-content_1fr]')}>
              {term}
              {/* In reading order the source comes before the plus: placed by row. */}
              {g.source && <span className={cn('col-span-full row-start-2 text-sm font-normal whitespace-nowrap text-ink-muted', CAP)}>{g.source}</span>}
              {tail && <span className={cn('col-start-2 row-start-1 flex', big ? 'ml-3.5' : 'ml-2.5', plus && 'justify-self-center')}>{tail}</span>}
            </span>
          </span>
        );
      })}
    </span>
  );
}
