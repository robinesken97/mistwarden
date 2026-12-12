// Added for Mistwarden on 2026-12-12.
// A pill that is on or off, in place of a checkbox: on, the brand border and a
// tinted fill; off, a grey border and muted text. 36 px with a mouse (the height of the HP stepper beside it), 44 px and
// 16 px text on a touch screen; the label centred on its cap height.

import type { ReactNode } from 'react';
import { cn } from '@/utils/cn';

const PILL = 'inline-flex h-9 shrink-0 items-center justify-center whitespace-nowrap rounded-full border px-3 text-sm transition-colors pointer-coarse:h-11 pointer-coarse:text-base focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand';
const ON = 'border-brand bg-brand/15 font-semibold text-brand-ink';
const OFF = 'border-ink/20 font-medium text-ink-muted hover:text-ink';

/** The pill's classes for a control that is not a TogglePill itself (a menu's button): on or off, same size and colours. */
export const togglePillClass = (on: boolean) => `${PILL} ${on ? ON : OFF}`;

export default function TogglePill({ on, onToggle, title, className, children, ...data }: {
  on: boolean;
  onToggle: () => void;
  title?: string;
  className?: string;
  children: ReactNode;
} & { [key: `data-${string}`]: string | boolean | undefined }) {
  return (
    <button type="button" aria-pressed={on} title={title} onClick={onToggle} className={cn(PILL, on ? ON : OFF, className)} {...data}>
      <span className="[text-box:trim-both_cap_alphabetic]">{children}</span>
    </button>
  );
}
