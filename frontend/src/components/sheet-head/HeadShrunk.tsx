// Added for Mistwarden on 2026-12-22.
/**
 * The head in one line, once the sheet's body is scrolled: name, hit points with their bar, AC and the turn's symbols. A
 * press opens the full head. A name that does not fit beside the rest takes its own line.
 */

import type { ReactNode } from 'react';
import { Heart, Shield } from 'lucide-react';
import { HpBar } from '@/components/ui/HpField';
import { headBarFill, HEAD_BAR } from './bar';
import { cn } from '@/utils/cn';
import { INK, INK_ROW } from './types';
import { turnFields, type Turn } from './turnState';
import TurnSymbol from './TurnSymbol';
import InkIcon from './InkIcon';

interface HeadShrunkProps {
  name: string;
  hp?: { current: number; max: number; temp?: number };
  ac?: number | string;
  /** Left out outside a fight. */
  turn?: Turn;
  onOpen: () => void;
  /** The head's "..." or X, 32 px wide. */
  end?: ReactNode;
}

/** The line through a used symbol, cut out of its ground. */
const STRIKE = 'h-0.5 rounded-full bg-ink-muted shadow-[0_0_0_1.5px_rgb(var(--rgb-bg-surface))]';
/** Over the circle with the plus it spares the plus. */
const BONUS_STRIKE = 'h-[5px] bg-[linear-gradient(rgb(var(--rgb-bg-surface))_1.5px,rgb(var(--rgb-ink-muted))_1.5px_3.5px,rgb(var(--rgb-bg-surface))_3.5px)] [mask-image:radial-gradient(circle,transparent_5px,#000_5.5px)]';

export default function HeadShrunk({ name, hp, ac, turn, onOpen, end }: HeadShrunkProps) {
  const temp = hp?.temp ?? 0;
  return (
    <div data-head-shrunk className="@container relative flex min-h-15 flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2.5">
      {/* Under everything: the whole row opens the head, and the end slot stays its own button. */}
      <button type="button" aria-label={`Show the whole head of ${name}`} onClick={onOpen} className="absolute inset-0 outline-hidden focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand" />
      <h2 className={cn('pointer-events-none max-w-full font-body text-base font-bold break-words text-ink', INK)}>{name}</h2>
      <div className="pointer-events-none flex min-w-max flex-1 items-center gap-2">
        {hp && (
          <div role="img" aria-label={`Hit points ${hp.current}${temp > 0 ? `, ${temp} temporary` : ''}, of ${hp.max}`} className="relative">
            <span className={cn(INK_ROW, 'gap-1.5 text-sm whitespace-nowrap')}>
              <InkIcon size={16}><Heart className="size-4 text-ink-muted" aria-hidden="true" /></InkIcon>
              <span className={INK}>
                <b className="text-ink">{hp.current}{temp > 0 && <span className="text-info-ink">{` +${temp}`}</span>}</b> <span className="text-ink-muted">{`/ ${hp.max}`}</span>
              </span>
            </span>
            {/* Hangs under the figures, which stay on the name's line. */}
            <HpBar hp={{ current: hp.current, max: hp.max, temp }} fill={headBarFill(hp.max > 0 ? Math.max(0, Math.min(1, hp.current / hp.max)) : 0)} className={cn(HEAD_BAR, 'absolute inset-x-0 top-full mt-[5px] h-1')} />
          </div>
        )}
        <div className="ml-auto flex items-center gap-2">
          {ac !== undefined && (
            <div role="img" aria-label={`Armor Class ${ac}`} className={cn(INK_ROW, 'gap-1.5 text-base font-bold text-ink')}>
              <InkIcon size={18}><Shield className="size-4.5 text-ink-secondary" aria-hidden="true" /></InkIcon>
              <span className={INK}>{ac}</span>
            </div>
          )}
          {/* 28 px from symbol to symbol at every width: a name that does not fit takes its own line instead. */}
          {turn && <div className="flex items-center gap-2">{turnFields(turn).map(({ slot, used, badge, said }) => (
            <span key={slot} role="img" aria-label={said} title={`${said}.`} className={cn('pointer-events-auto relative flex size-5 shrink-0 items-center justify-center', used ? 'text-ink-muted' : 'text-brand-ink', badge && 'mr-1')} onClick={onOpen}>
              <TurnSymbol slot={slot} size={18} className={used ? 'opacity-55' : undefined} />
              {used && <span data-turn-strike aria-hidden="true" className={cn('absolute -inset-x-0.5 top-1/2 -translate-y-1/2 rotate-45', slot === 'bonus' ? BONUS_STRIKE : STRIKE)} />}
              {badge && (
                <span className="absolute -top-3 left-4 z-10 inline-flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-brand-ink px-[3px] text-xs font-bold text-brand-text shadow-[0_0_0_2px_rgb(var(--rgb-bg-surface))] @max-[20.625rem]:-top-4 @max-[20.625rem]:left-0.5">
                  <span className={INK}>{badge}</span>
                </span>
              )}
            </span>
          ))}</div>}
        </div>
        {end && <div className="pointer-events-auto -mr-2 flex shrink-0 @max-[20.625rem]:-ml-1 [&_button>svg]:size-5">{end}</div>}
      </div>
    </div>
  );
}
