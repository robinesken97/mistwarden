// ============================================
// ChoiceSegments: a caption over two or more choices side by side, one on
//
// The house's segmented control: equal columns in a tinted track, the chosen
// one tinted and outlined in the brand colour; 32 px segments in a 40 px track with a mouse, 44 px segments on
// a touch screen. A radiogroup: the arrows move the choice, Tab reaches only
// the chosen segment.
// ============================================

import { useId, useRef } from 'react';
import { cn } from '@/utils/cn';

/** The track and a segment's chosen and plain look, for rows that keep their own markup (aria-pressed, icons, two lines). */
export const SEGMENT_TRACK = 'gap-1 rounded-xl bg-ink/5 p-1';
export const SEGMENT_ON = 'bg-brand/20 font-semibold text-brand-ink ring-1 ring-inset ring-brand/50 shadow-[0_1px_2px_rgb(0_0_0/0.25)]';
export const SEGMENT_OFF = 'font-medium text-ink-muted hover:text-ink';
/** A segment's box: at least 32 px with a mouse, 44 px on a touch screen, its content centred; a long label wraps. */
export const SEGMENT_BUTTON = 'flex min-h-8 pointer-coarse:min-h-11 min-w-0 items-center justify-center gap-2 rounded-lg px-2 py-1 text-center text-sm leading-tight transition-[color,background-color,box-shadow] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-60';

export interface ChoiceSegmentsProps<T extends string> {
  /** The caption above, which names the group. */
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
  disabled?: boolean;
  /** Choices that cannot be picked, such as Custom, which is only what the other settings make. */
  disabledValues?: readonly T[];
  /** Described by, such as a help line under the control. */
  describedBy?: string;
  /** Names the group for screen readers only, when the segments say it themselves. */
  hideLabel?: boolean;
  className?: string;
}

export default function ChoiceSegments<T extends string>({ label, value, options, onChange, disabled, disabledValues, describedBy, hideLabel, className }: ChoiceSegmentsProps<T>) {
  const labelId = useId();
  const group = useRef<HTMLDivElement>(null);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const at = options.findIndex(([v]) => v === value);
    let next = at;
    do next = (next + step + options.length) % options.length; while (disabledValues?.includes(options[next][0]) && next !== at);
    onChange(options[next][0]);
    group.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus();
  };

  return (
    <div className={className}>
      <div id={labelId} className={hideLabel ? 'sr-only' : 'mb-1 text-xs font-medium text-ink-muted'}>{label}</div>
      <div
        ref={group}
        role="radiogroup"
        aria-labelledby={labelId}
        aria-describedby={describedBy}
        onKeyDown={onKeyDown}
        className={cn('grid grid-flow-col auto-cols-fr', SEGMENT_TRACK)}
      >
        {options.map(([v, text], i) => {
          const on = v === value;
          // With nothing chosen yet, Tab reaches the first segment.
          const tabStop = on || (i === 0 && !options.some(([o]) => o === value));
          return (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={tabStop ? 0 : -1}
              disabled={disabled || disabledValues?.includes(v)}
              onClick={() => onChange(v)}
              className={cn(
                'flex h-8 pointer-coarse:h-11 min-w-0 items-center justify-center rounded-lg px-3 text-sm whitespace-nowrap transition-[color,background-color,box-shadow]',
                'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-60',
                on ? SEGMENT_ON : SEGMENT_OFF,
              )}
            >
              <span className="[text-box:trim-both_cap_alphabetic]">{text}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
