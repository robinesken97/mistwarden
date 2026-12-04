// Added for Mistwarden on 2026-12-04.
// ============================================
// IconButton: the outlined square action of a panel row
//
// Lifted from the Gallery row's Rename / Move / Remove buttons: a 32 px box
// with a mouse, 36 px on a touch screen (`pointer-coarse:`), the icon half
// the box, and a 44-px hit area around it on a touch screen (`touch-hit`), so
// a dense row keeps its drawn size. `label` is the accessible name and is
// required; `showLabel` also writes it beside the icon, and the box then
// grows to fit the text.
// ============================================

import { forwardRef } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';

export type IconButtonTone = 'accent' | 'danger';

export interface IconButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  icon: LucideIcon;
  /** What the button does, for screen readers ("Rename Map 3"). */
  label: string;
  /** Write `label` beside the icon as well. */
  showLabel?: boolean;
  /** The colour the icon turns on hover. Default 'accent'. */
  tone?: IconButtonTone;
}

// Whole class names, so Tailwind finds them.
const HOVER: Record<IconButtonTone, string> = {
  accent: 'hover:text-accent-ink',
  danger: 'hover:text-danger-ink',
};

const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon: Icon, label, showLabel = false, tone = 'accent', type = 'button', className, ...rest },
  ref
) {
  return (
    <button
      ref={ref}
      type={type}
      // Shown, the text names it; alone, the icon needs the label.
      aria-label={showLabel ? undefined : label}
      className={cn(
        'touch-hit inline-flex shrink-0 items-center justify-center rounded-[10px] border border-ink/20 text-warm-gray',
        // No focus style of its own: the browser's ring, as the Gallery's buttons had.
        'hover:bg-warm-amber/10',
        'disabled:opacity-50 disabled:cursor-not-allowed',
        showLabel ? 'h-8 pointer-coarse:h-9 gap-u8 px-u8 text-sm' : 'size-8 pointer-coarse:size-9',
        HOVER[tone],
        className
      )}
      {...rest}
    >
      <Icon className="size-4 shrink-0 pointer-coarse:size-[18px]" aria-hidden="true" />
      {showLabel && label}
    </button>
  );
});

export default IconButton;
