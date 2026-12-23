// Added for Mistwarden on 2026-12-22.
/** Up to five facts in one row (AC, Speed or Walk, Fly, Swim, Initiative, Proficiency): figure over symbol and word, flush left and right. Of exactly three, the middle one stands on the row's middle. */

import type { ReactNode } from 'react';
import { OUT_OF_USE } from '@/components/character-sheets/fifth-edition/sheetStyle';
import { cn } from '@/utils/cn';
import { INK, PRESS, type HeadButtonProps } from './types';
import InkIcon from './InkIcon';
import { endOnInk } from './bearing';

export interface HeadFact {
  id: string;
  figure: ReactNode;
  word: string;
  /** 14 px. */
  icon: ReactNode;
  /** The name for a screen reader; "word figure" where left out. */
  label?: string;
  /** Out of use (the own sheet's while a form is on), still readable. */
  dim?: boolean;
  /** Present: the fact is a button. */
  buttonProps?: HeadButtonProps;
}

export default function HeadFacts({ facts }: { facts: HeadFact[] }) {
  return (
    <div data-head-facts className={cn('mt-[1.0125rem] gap-2', facts.length === 3 ? 'grid grid-cols-[1fr_auto_1fr] [&>:first-child]:justify-self-start [&>:last-child]:justify-self-end' : 'flex justify-between')}>
      {facts.map(({ id, figure, word, icon, label, dim, buttonProps }, index) => {
        const said = label ?? `${word} ${figure}`;
        const content = (
          <>
            <span className={cn('text-2xl font-bold text-ink', INK)}>{figure}</span>
            {/* As high as its symbol, which sets the air between figure and word. */}
            <span className="flex h-3 items-center gap-1.5 text-sm whitespace-nowrap text-ink-muted">
              <InkIcon size={12} cut="all">{icon}</InkIcon>
              <span ref={index === facts.length - 1 ? endOnInk : undefined} className={INK}>{word}</span>
            </span>
          </>
        );
        const column = cn('flex flex-col items-center gap-[0.53125rem]', dim && OUT_OF_USE);
        return buttonProps ? (
          <button key={id} type="button" aria-label={said} {...buttonProps} className={cn(column, PRESS, '-mx-1.5 -my-1.5 px-1.5 py-1.5')}>{content}</button>
        ) : (
          <div key={id} role="group" aria-label={said} className={column}>{content}</div>
        );
      })}
    </div>
  );
}
