import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from '@/utils/cn';
import { dieForExpression, formatFormula, type DieFace } from '@/utils/rollFormula';

/** Outline icons of the die faces, 24 x 24, copied from the approved mock (mock-src/icons.svg). */
const FACE_PATHS: Record<DieFace, ReactNode> = {
  4: <><path d="M12 3 21 19.5H3Z" /><path d="M12 3v16.5" /></>,
  6: <><rect x="4" y="4" width="16" height="16" rx="3" /><circle cx="9" cy="9" r="1" fill="currentColor" /><circle cx="15" cy="15" r="1" fill="currentColor" /><circle cx="12" cy="12" r="1" fill="currentColor" /></>,
  8: <><path d="M12 2.5 21 12l-9 9.5L3 12Z" /><path d="M3 12h18M12 2.5 8 12l4 9.5 4-9.5Z" /></>,
  10: <><path d="M12 2.5 21 10.5 12 21.5 3 10.5Z" /><path d="M12 2.5 8 12.5l4 2 4-2Z" /><path d="M3 10.5l5 2M21 10.5l-5 2M12 14.5v7" /></>,
  12: <><path d="M12 2.5 21 9l-3.4 10.5H6.4L3 9Z" /><path d="M12 7l4.3 3.1-1.6 5H9.3l-1.6-5Z" /><path d="M12 2.5V7M21 9l-4.7 1.1M17.6 19.5l-2.9-4.4M6.4 19.5l2.9-4.4M3 9l4.7 1.1" /></>,
  20: <><path d="M12 2.5 20.5 7.3v9.4L12 21.5l-8.5-4.8V7.3Z" /><path d="M12 7.6 7.4 15.4h9.2Z" /><path d="M12 2.5v5.1M3.5 7.3l3.9 8.1M20.5 7.3l-3.9 8.1M3.5 16.7l3.9-1.3M20.5 16.7l-3.9-1.3M12 21.5l-4.6-6.1M12 21.5l4.6-6.1" /></>,
};

interface DieButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> {
  /** The roll's formula as `1d20+7`; it picks the die and names the button. */
  expression: string;
}

/**
 * The square die button of a roll entry (Mistwarden, 2026-12-13, from the approved roll block): the die the formula rolls,
 * in outline, 44 px, left of the formula. Pressing it rolls, as the entry's own roll control does. Draws nothing for a
 * formula without dice. Anything else a roll control carries (role, the sheet's roll attributes) is passed on.
 */
export function DieButton({ expression, className, ...props }: DieButtonProps) {
  const face = dieForExpression(expression);
  if (face === null) return null;
  return (
    <button
      type="button"
      aria-label={`Roll ${formatFormula(expression)}`}
      {...props}
      className={cn(
        'inline-grid size-11 shrink-0 place-items-center rounded-[12px] bg-accent/15 text-accent-ink ring-1 ring-inset ring-accent/45 transition-colors hover:bg-accent/25 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand',
        className,
      )}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-7 fill-none stroke-current [stroke-linecap:round] [stroke-linejoin:round]" strokeWidth={1.5}>{FACE_PATHS[face]}</svg>
    </button>
  );
}
