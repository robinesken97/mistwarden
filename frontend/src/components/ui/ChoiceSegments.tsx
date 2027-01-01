// ============================================
// ChoiceSegments: a caption over two or more choices side by side, one on
//
// The house's segmented control: equal columns in a grey track, the chosen
// one filled a shade lighter (style B, Robin 13.12.); 36 px segments in a 40 px track with a mouse, 44 px segments on
// a touch screen. A radiogroup: the arrows move the choice, Tab reaches only
// the chosen segment.
// ============================================

import { useId, useRef, type ReactNode } from 'react';
import { cn } from '@/utils/cn';
import { FieldLabel } from './SettingsBlocks';

/** The track and a segment's chosen and plain look, for rows that keep their own markup (aria-pressed, icons, two lines). */
export const SEGMENT_TRACK = 'gap-0.5 rounded-[10px] bg-fill p-0.5';
/** The chosen segment is lilac-tinted, as the approved sketches draw it. */
export const SEGMENT_ON = 'bg-brand/22 font-semibold text-ink';
export const SEGMENT_OFF = 'font-medium text-ink-secondary hover:text-ink';
/**
 * A segment's or a tab's words (index.css .segment-label): centred on their cap height (cap-trimmed, so the chosen
 * semibold words and the plain medium ones sit on one centre whatever the font's ascent), one line, an ellipsis when
 * they do not fit. Every segmented control and tab bar uses it: ChoiceSegments, cardParts Seg and CardTabs, the settings tabs.
 */
export const SEGMENT_LABEL = 'segment-label';
/** The segment sizes: `control` 36 px with a mouse, 44 on touch (ChoiceSegments, the rail cards); `field` 44 px and `beside` 40 px, 16 px words (Spell area); `tools` an icon beside a 14 px word in a grid (Draw, the walls' tools); `card` 40 px in a 44 px track (the rail cards' Seg). */
export const SEGMENT_SIZE = {
  control: 'h-9 pointer-coarse:h-11 gap-2 text-sm pointer-coarse:text-[1rem]',
  field: 'h-11 gap-2 text-base',
  beside: 'h-10 gap-2 text-base',
  tools: 'h-11 gap-1.5 px-0.5! text-sm font-semibold',
  card: 'h-10 pointer-coarse:h-11 gap-1.5 text-sm font-semibold pointer-coarse:text-[1rem]',
} as const;
/** A segment's box: at least 36 px with a mouse, 44 px on a touch screen (16 px text there), its content centred; a long label wraps. */
export const SEGMENT_BUTTON = 'flex min-h-9 pointer-coarse:min-h-11 min-w-0 items-center justify-center gap-2 rounded-lg px-2 py-1 text-center text-sm pointer-coarse:text-[1rem] leading-tight transition-[color,background-color,box-shadow] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-60';

export interface ChoiceSegmentsProps<T extends string> {
  /** The caption above, which names the group. */
  label: string;
  /** The game value's symbol before the caption. */
  icon?: ReactNode;
  /** Null: nothing chosen yet (Tab reaches the first segment). */
  value: T | null;
  options: readonly (readonly [T, ReactNode])[];
  onChange: (value: T) => void;
  disabled?: boolean;
  /** Choices that cannot be picked, such as Custom, which is only what the other settings make. */
  disabledValues?: readonly T[];
  /** Described by, such as a help line under the control. */
  describedBy?: string;
  /** Names the group for screen readers only, when the segments say it themselves. */
  hideLabel?: boolean;
  /** A choice the app suggests but does not pick (Automation "Suggest"): a dashed accent rim on its segment; a tap takes it. */
  suggested?: T | null;
  /** Each segment as wide as its words, the free width shared out (mock `.seg.fit`): long words in a narrow track (Disadvantage at 360 px). */
  fit?: boolean;
  /** A label too long for its segment takes a second line (names of creatures), and every segment grows with it. */
  wraps?: boolean;
  /** A chosen segment's own look by its value, where the choice has a colour of its meaning (a disposition, the Spirit Realm). */
  chosenClass?: Partial<Record<T, string>>;
  className?: string;
}

export default function ChoiceSegments<T extends string>({ label, value, options, onChange, disabled, disabledValues, describedBy, hideLabel, suggested, fit, wraps, chosenClass, className, icon }: ChoiceSegmentsProps<T>) {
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
    <div data-box={hideLabel ? '' : undefined} className={cn(!hideLabel && 'block-col flex flex-col gap-3', className)}>
      {hideLabel ? <div id={labelId} className="sr-only">{label}</div> : <FieldLabel as="div" id={labelId} icon={icon}>{label}</FieldLabel>}
      <div
        ref={group}
        role="radiogroup"
        aria-labelledby={labelId}
        aria-describedby={describedBy}
        onKeyDown={onKeyDown}
        className={cn('grid grid-flow-col', fit ? 'auto-cols-auto' : 'auto-cols-fr', SEGMENT_TRACK)}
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
                'flex min-w-0 items-center justify-center rounded-lg whitespace-nowrap transition-[color,background-color,box-shadow]', SEGMENT_SIZE.control, wraps && 'h-auto! min-h-9 py-1.5 leading-5 pointer-coarse:min-h-11',
                'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-60',
                fit ? 'px-2' : 'px-3',
                on ? (chosenClass?.[v] ?? SEGMENT_ON) : SEGMENT_OFF,
                !on && v === suggested && 'border border-dashed border-brand text-ink',
              )}
            >
              <span className={cn(SEGMENT_LABEL, wraps && 'whitespace-normal!')}>{text}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
