// Added for Mistwarden on 2026-12-22.
/** Up to five facts in one row (AC, Speed or Walk, Fly, Swim, Initiative, Proficiency): figure over symbol and word, flush left and right. Of exactly three, the middle one stands on the row's middle. */

import type React from 'react';
import { useId, type ReactNode } from 'react';
import { RollPartsTip } from '@/components/character-sheets/RollPartsTip';
import { readWorkings, workingsAttribute, workingsText, type RollWorkings } from '@/components/character-sheets/RollWorkings';
import { usePartsTipByHand } from '@/components/character-sheets/useRollPartsTip';
import { cn } from '@/utils/cn';
import { INK, PRESS, type HeadButtonProps } from './types';
import InkIcon from './InkIcon';
import { bearing, endOnInk } from './bearing';

export interface HeadFact {
  id: string;
  figure: ReactNode;
  word: string;
  /** 14 px. */
  icon: ReactNode;
  /** The name for a screen reader; "word figure" where left out. */
  label?: string;
  /** Present: the fact is a button. */
  buttonProps?: HeadButtonProps;
  /** What the figure is made of, where no roll says it: shown on hover, keyboard focus and a press and hold. */
  parts?: RollWorkings;
  /** Small marks right of the figure, on the middle of its capitals; they take no room. */
  mark?: ReactNode;
}

/** A fact that tells but does nothing: no fill under a mouse, a focus ring, and a held finger selects no text. */
const PARTS = '-mx-1.5 -my-1.5 rounded-lg px-1.5 py-1.5 outline-hidden select-none [-webkit-touch-callout:none] focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand';

/** 6 px of ink between a figure and its marks: the last glyph's side bearing is taken off the margin. */
const besideFigure = (el: HTMLSpanElement | null) => {
  if (el?.previousElementSibling) el.style.marginLeft = `${6 - bearing(el.previousElementSibling).right}px`;
};

export default function HeadFacts({ facts }: { facts: HeadFact[] }) {
  const { tip, props } = usePartsTipByHand();
  const described = useId();
  // The sheet's root shows the same tooltip for its rolls: what a fact here tells stops here, or there would be two.
  const told = {
    ...props,
    onPointerOver: (event: React.PointerEvent) => { event.stopPropagation(); props.onPointerOver(event); },
    onFocus: (event: React.FocusEvent) => { event.stopPropagation(); props.onFocus(event); },
  };
  return (
    <>
      <div data-head-facts className={cn('mt-[1.0125rem] gap-2', facts.length === 3 ? 'grid grid-cols-[1fr_auto_1fr] [&>:first-child]:justify-self-start [&>:last-child]:justify-self-end' : 'flex justify-between')}>
        {facts.map(({ id, figure, word, icon, label, buttonProps, parts, mark }, index) => {
          const said = label ?? `${word} ${figure}`;
          // A rolling fact carries its parts on the button. Heard after the name, as the card is seen on a hover.
          const workings = parts ?? readWorkings(buttonProps?.['data-roll-parts']);
          const describedBy = workings ? `${described}-${id}` : undefined;
          const content = (
            <>
              {workings && <span id={describedBy} className="sr-only">{workingsText(workings)}</span>}
              <span className="relative">
                <span className={cn('block text-2xl font-bold text-ink', INK)}>{figure}</span>
                {mark && <span ref={besideFigure} className="absolute inset-y-0 left-full flex items-center gap-1.5">{mark}</span>}
              </span>
              {/* As high as its symbol, which sets the air between figure and word. */}
              <span className="flex h-3 items-center gap-1.5 text-sm whitespace-nowrap text-ink-muted">
                <InkIcon size={12} cut="all">{icon}</InkIcon>
                <span ref={index === facts.length - 1 ? endOnInk : undefined} className={INK}>{word}</span>
              </span>
            </>
          );
          const column = 'flex flex-col items-center gap-[0.53125rem]';
          return buttonProps ? (
            <button key={id} type="button" aria-label={said} aria-describedby={describedBy} {...(parts && { 'data-roll-parts': workingsAttribute(parts), ...told })} {...buttonProps} className={cn(column, PRESS, '-mx-1.5 -my-1.5 px-1.5 py-1.5')}>{content}</button>
          ) : (
            <div key={id} role="group" aria-label={said} aria-describedby={describedBy} className={cn(column, parts && PARTS)}
              {...(parts && { tabIndex: 0, 'data-roll-parts': workingsAttribute(parts), ...told })}>{content}</div>
          );
        })}
      </div>
      {tip && <RollPartsTip anchor={tip.el} workings={tip.workings} />}
    </>
  );
}
