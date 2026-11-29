// ============================================
// CheckChip: a yes/no choice drawn as a pill, not as a box
//
// The house style has no checkboxes. This is a label around a real, visually
// hidden checkbox, so the keyboard, screen readers and forms see what they
// always did; the pill is what a finger or mouse presses: 32 px high with a
// mouse, 44 px on a touch screen, tinted with a filled dot while on. Without
// children it is a round chip (death saves, a mark beside a name).
// ============================================

import { cn } from '@/utils/cn';

export type CheckChipTone = 'brand' | 'success' | 'danger' | 'info' | 'spirit';

// Whole class names, so Tailwind finds them.
const ON: Record<CheckChipTone, string> = {
  brand: 'has-[:checked]:border-brand has-[:checked]:bg-brand/15 has-[:checked]:text-brand-ink',
  success: 'has-[:checked]:border-success has-[:checked]:bg-success/15 has-[:checked]:text-success-ink',
  danger: 'has-[:checked]:border-danger has-[:checked]:bg-danger/15 has-[:checked]:text-danger-ink',
  info: 'has-[:checked]:border-info has-[:checked]:bg-info/15 has-[:checked]:text-info-ink',
  spirit: 'has-[:checked]:border-spirit has-[:checked]:bg-spirit/15 has-[:checked]:text-spirit-ink',
};

export interface CheckChipProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'className' | 'children'> {
  children?: React.ReactNode;
  tone?: CheckChipTone;
  /** Classes for the pill itself (width, margins). */
  className?: string;
}

export default function CheckChip({ children, tone = 'brand', className, title, ...input }: CheckChipProps) {
  return (
    <label
      title={title}
      className={cn(
        'group inline-flex shrink-0 cursor-pointer select-none items-center justify-center gap-2 rounded-full border border-ink-muted/30 text-sm font-semibold text-ink-secondary transition-colors hover:bg-ink/5',
        // Always semibold, so ticking never changes the width.
        children ? 'min-h-8 px-3 pointer-coarse:min-h-11' : 'size-8 pointer-coarse:size-11',
        ON[tone],
        'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-brand',
        'has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-40',
        className,
      )}
    >
      <input {...input} type="checkbox" className="sr-only" />
      <span aria-hidden="true" className="size-2 shrink-0 rounded-full border border-current group-has-[:checked]:bg-current" />
      {children}
    </label>
  );
}
