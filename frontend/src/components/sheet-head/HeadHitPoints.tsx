// Added for Mistwarden on 2026-12-22.
/**
 * The head's hit points: heart, current, temporary in blue and maximum in one line, the bar under it. `word` says Dying,
 * Stable or Dead at the right; `right` is a creature's own slot (Undo, Immune). Pressable when the owner gives a callback.
 */

import type { ReactNode } from 'react';
import { Heart } from 'lucide-react';
import { HpBar } from '@/components/ui/HpField';
import { headBarFill, HEAD_BAR } from './bar';
import { cn } from '@/utils/cn';
import { INK, PRESS, type HeadButtonProps } from './types';
import InkIcon from './InkIcon';

const WORD_TONE = { Dying: 'text-ring-harm', Stable: 'text-info-ink', Dead: 'text-ink-muted' } as const;

interface HeadHitPointsProps {
  current: number;
  /** Left out where the maximum is unknown: no "/ max" and no bar. */
  max?: number;
  temp?: number;
  word?: keyof typeof WORD_TONE;
  right?: ReactNode;
  onPress?: () => void;
  buttonProps?: HeadButtonProps;
}

export default function HeadHitPoints({ current, max, temp = 0, word, right, onPress, buttonProps }: HeadHitPointsProps) {
  const said = `Hit points ${current}${temp > 0 ? `, ${temp} temporary` : ''}${max === undefined ? '' : `, of ${max}`}${word ? `, ${word}` : ''}`;
  const figures = (
    <>
      <InkIcon size={20} className="self-center"><Heart className="size-5 text-ink-muted" aria-hidden="true" /></InkIcon>
      <span className="flex items-baseline gap-2">
        <span className={cn('text-[2rem] font-bold text-ink', INK)}>{current}</span>
        {temp > 0 && <span className={cn('text-xl font-bold text-info-ink', INK)}>{`+${temp}`}</span>}
        {max !== undefined && <span className={cn('text-xl font-medium text-ink-muted', INK)}>{`/ ${max}`}</span>}
      </span>
    </>
  );
  const line = 'flex items-baseline gap-2 whitespace-nowrap';
  return (
    <div data-head-hp className="mt-[0.89375rem]">
      <div className="flex items-baseline gap-2">
        {onPress || buttonProps ? (
          // With its panel open the figures stand plain (the sketch), the pointer still over them.
          <button type="button" aria-label={said} {...buttonProps} onClick={onPress ?? buttonProps?.onClick} className={cn(line, PRESS, '-mx-2 -my-1.5 px-2 py-1.5 aria-expanded:hover:bg-transparent')}>
            {figures}
          </button>
        ) : (
          <div role="img" aria-label={said} className={line}>{figures}</div>
        )}
        {/* The word stands on the figure's baseline. */}
        {word && <span className={cn('ml-auto text-xl font-bold', WORD_TONE[word], INK)}>{word}</span>}
        {/* No height of its own: centred on the figure's capitals, whatever stands in it. */}
        {right && <div className={cn('flex h-0 items-center gap-4 self-center', word ? 'ml-2' : 'ml-auto')}>{right}</div>}
      </div>
      {max !== undefined && <HpBar hp={{ current, max, temp }} fill={headBarFill(current, max)} className={cn(HEAD_BAR, 'mt-[0.65625rem] h-1.5')} />}
    </div>
  );
}
