// Added for Mistwarden on 2026-12-22.
/**
 * The head in one line, once the sheet's body is scrolled: name, hit points with their bar, AC and the turn's symbols. A
 * press opens the full head.
 */

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Heart, Shield } from 'lucide-react';
import { HpBar } from '@/components/ui/HpField';
import { headBarFill, HEAD_BAR } from './bar';
import { cn } from '@/utils/cn';
import { INK, INK_ROW, ON_BRAND, WORD_TONE } from './types';
import { turnFields, type Turn } from './turnState';
import TurnSymbol from './TurnSymbol';
import HeadPill, { type ModePill } from './HeadPill';
import InkIcon, { SKETCH_LINE } from './InkIcon';

interface HeadShrunkProps {
  name: string;
  /** Without `max` no "/ max" and no bar. `word`: at 0 hit points it stands where the bar is (kleinfragen/frage-4). */
  hp?: { current: number; max?: number; temp?: number; word?: keyof typeof WORD_TONE };
  ac?: number | string;
  /** Left out outside a fight. */
  turn?: Turn;
  onOpen: () => void;
  /** The head's "..." or X, 32 px wide. */
  end?: ReactNode;
  /** A stat block: its sketch sets the symbols 4 px apart (a sheet's 8), has no narrow rule. */
  creature?: boolean;
  /** Someone who only looks: a "View only" pill by the name, the turn's symbols muted (bogen-zustaende 7). */
  viewOnly?: boolean;
  /** A roll mode left on. */
  mode?: ModePill;
}

/** The line through a used symbol, cut out of its ground. */
const STRIKE = 'h-0.5 rounded-full bg-ink-muted shadow-[0_0_0_1.5px_rgb(var(--rgb-bg-surface))]';
/** Over the circle with the plus it spares the plus. */
const BONUS_STRIKE = 'h-[0.3125rem] bg-[linear-gradient(rgb(var(--rgb-bg-surface))_1.5px,rgb(var(--rgb-ink-muted))_1.5px_3.5px,rgb(var(--rgb-bg-surface))_3.5px)] [mask-image:radial-gradient(circle,transparent_5px,#000_5.5px)]';

export default function HeadShrunk({ name, hp, ac, turn, onOpen, end, creature, viewOnly, mode }: HeadShrunkProps) {
  const temp = hp?.temp ?? 0;
  const narrow = (classes: string) => !creature && classes;
  const box = useRef<HTMLDivElement>(null);
  const [wrapped, setWrapped] = useState(false);

  const word = hp?.word;

  // A name that does not fit beside the figures takes a line of its own (kleinfragen/frage-4, B): 16 above its capitals,
  // 12 to the figures, 16 under the bar. The figures' row is then as high as their capitals, the bar hangs under it.
  useLayoutEffect(() => {
    const root = box.current!;
    const measure = () => {
      const title = root.querySelector('h2')!.parentElement!;
      const figures = root.querySelector<HTMLElement>('[data-shrunk-figures]')!;
      setWrapped(figures.offsetTop > title.offsetTop + title.offsetHeight);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(root);
    return () => watch.disconnect();
  }, [name, hp, ac, turn, end, mode]);

  return (
    <div ref={box} data-head-shrunk className={cn('@container relative flex min-h-15 flex-wrap items-center gap-x-2 gap-y-3 px-4', wrapped ? (word ? 'py-4' : 'pt-4 pb-[1.5625rem]') : 'py-2')}>
      {/* Under everything: the whole row opens the head, and the end slot stays its own button. */}
      <button type="button" data-tour="sheet-head" aria-label={`Show the whole head of ${name}`} onClick={onOpen} className="absolute inset-0 outline-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand" />
      {/* As wide as the name is in one line: with no room for that beside the figures, they go under it. */}
      <div className="pointer-events-none flex max-w-full items-center gap-2">
        <h2 className={cn('font-body text-base leading-5 font-bold text-ink', INK)}>{name}</h2>
        {/* The pill adds no height, so the name stands where it does without it. */}
        {(viewOnly || mode) && <span className="-my-1.5 flex shrink-0"><HeadPill pill={mode ?? 'View only'} /></span>}
      </div>
      <div data-shrunk-figures="" className={cn('pointer-events-none flex min-w-max flex-1 items-center gap-2', wrapped && (word ? 'h-[1.84375rem]' : 'h-2.5'))}>
        {hp && (
          <div role="img" data-tour="sheet-hp" aria-label={`Hit points ${hp.current}${temp > 0 ? `, ${temp} temporary` : ''}${hp.max === undefined ? '' : `, of ${hp.max}`}${word ? `, ${word}` : ''}`} onClick={onOpen} className={cn('pointer-events-auto relative', word && 'flex flex-col items-center gap-[0.59375rem]')}>
            <span className={cn(INK_ROW, 'gap-1.5 text-sm whitespace-nowrap')}>
              <InkIcon size={16}><Heart className={cn('size-4', word ? 'text-ink' : 'text-ink-muted')} aria-hidden="true" /></InkIcon>
              <span className={INK}>
                <b className="text-ink">{hp.current}{temp > 0 && <span className="text-info-ink">{` +${temp}`}</span>}</b>{hp.max !== undefined && <span className="text-ink-muted">{` / ${hp.max}`}</span>}
              </span>
            </span>
            {word && <span className={cn('text-sm font-semibold', INK, word === 'Dying' ? 'text-danger-ink' : WORD_TONE[word])}>{word}</span>}
            {/* Hangs under the figures, which stay on the name's line. */}
            {!word && hp.max !== undefined && <HpBar hp={{ current: hp.current, max: hp.max, temp }} fill={headBarFill(hp.current, hp.max)} className={cn(HEAD_BAR, 'absolute inset-x-0 top-full mt-[5px] h-1')} />}
          </div>
        )}
        <div className="ml-auto flex items-center gap-2">
          {ac !== undefined && (
            <div role="img" aria-label={`Armor Class ${ac}`} className={cn(INK_ROW, 'gap-1.5 text-base font-bold text-ink')}>
              <InkIcon size={18}><Shield className="size-4.5 text-ink-secondary" aria-hidden="true" /></InkIcon>
              <span className={INK}>{ac}</span>
            </div>
          )}
          {turn && <div className={cn('flex items-center', creature ? 'gap-1' : 'gap-2 @max-[20.625rem]:gap-1.5')}>{turnFields(turn).map(({ slot, used, badge, said }) => (
            <span key={slot} role="img" aria-label={said} title={`${said}.`} className={cn('pointer-events-auto relative flex size-5 shrink-0 items-center justify-center', narrow('@max-[20.625rem]:w-4.5'), used || viewOnly ? 'text-ink-muted' : 'text-brand-ink', badge && cn('mr-1', narrow('@max-[20.625rem]:mr-0')))} onClick={onOpen}>
              <span className={cn('contents', SKETCH_LINE)}><TurnSymbol slot={slot} size={18} className={used ? 'opacity-55' : undefined} /></span>
              {used && <span data-turn-strike aria-hidden="true" className={cn('absolute -inset-x-0.5 top-1/2 -translate-y-1/2 rotate-45', slot === 'bonus' ? BONUS_STRIKE : STRIKE)} />}
              {badge && (
                <span className={cn('absolute -top-3 left-4 z-10 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-brand-ink px-[3px] text-xs font-bold shadow-[0_0_0_2px_rgb(var(--rgb-bg-surface))] @max-[20.625rem]:-top-4 @max-[20.625rem]:left-0.5', ON_BRAND)}>
                  <span className={INK}>{badge}</span>
                </span>
              )}
            </span>
          ))}</div>}
        </div>
        {end && <div className={cn('pointer-events-auto relative -mr-2 flex shrink-0 [&_button>svg]:size-5', narrow('@max-[20.625rem]:-ml-1'), SKETCH_LINE)}>{end}</div>}
      </div>
    </div>
  );
}
