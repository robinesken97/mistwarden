// ============================================
// CheckChip: a yes/no choice drawn as a pill, not as a box
//
// The house style has no checkboxes. This is a label around a real, visually
// hidden checkbox, so the keyboard, screen readers and forms see what they
// always did; the pill is what a finger or mouse presses: 32 px high with a
// mouse, 44 px on a touch screen, tinted with a filled dot while on. Without
// children it is a round chip (death saves, a mark beside a name). In a pill
// wider than its words the dot keeps its place at the left, so the dots of a
// column of pills line up, and the words are centred in the rest. The words
// are trimmed to their cap height (text-box), so the capitals sit in the
// middle of the pill whatever the theme's font, level with the dot. Browsers
// without text-box (Safari 17) centre the line box instead, a pixel lower at
// most.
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

/**
 * The round mark of a choice in a list whose rows carry descriptions (radio
 * cards): the row's label carries `group/mark`, its input is `sr-only`, and
 * this span shows it, ringed in brand with a dot while chosen and outlined
 * while the keyboard is on it.
 */
export const RADIO_MARK =
  'size-4 shrink-0 rounded-full border-2 border-ink-muted/60 transition-colors group-has-[:checked]/mark:border-brand group-has-[:checked]/mark:bg-[radial-gradient(circle,var(--color-brand)_38%,transparent_44%)] group-has-[:focus-visible]/mark:outline-2 group-has-[:focus-visible]/mark:outline-offset-2 group-has-[:focus-visible]/mark:outline-brand';

export interface CheckChipProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'className' | 'children' | 'size'> {
  children?: React.ReactNode;
  tone?: CheckChipTone;
  /** Classes for the pill itself (width, margins). */
  className?: string;
  /**
   * The chip's height at every pointer (pilot, canvas C11): 'hit' 32 px drawn with a 44 px hit area overhanging
   * (hit-44), 'box' 44 px drawn. Left out: 32 px with a mouse, 44 on a touch screen.
   */
  chip?: 'hit' | 'box';
}

export default function CheckChip({ children, tone = 'brand', className, title, chip, ...input }: CheckChipProps) {
  return (
    <label
      title={title}
      className={cn(
        // chip 'hit' (pilot): dot → words as wide as words → edge (12), so the words sit centred between the dot and the right edge (rules §3).
        'group inline-flex shrink-0 cursor-pointer select-none items-center justify-center rounded-full border border-ink-muted/30 text-sm font-semibold text-ink-secondary transition-colors hover:bg-ink/5',
        // Always semibold, so ticking never changes the width.
        children
          ? cn('inline-grid grid-cols-[0.5rem_minmax(0,1fr)] content-center items-center px-3', chip === 'hit' ? 'min-h-8 hit-44 gap-3' : chip === 'box' ? 'min-h-11 gap-2' : 'min-h-8 gap-2 pointer-coarse:min-h-11')
          : cn('gap-2', chip === 'hit' ? 'size-8 hit-44' : chip === 'box' ? 'size-11' : 'size-8 pointer-coarse:size-11'),
        ON[tone],
        'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-1 has-[:focus-visible]:outline-brand',
        'has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-40',
        className,
      )}
    >
      <input {...input} type="checkbox" className="sr-only" />
      <span aria-hidden="true" className="size-2 shrink-0 rounded-full border border-current group-has-[:checked]:bg-current" />
      {children && <span className="text-center [text-box:trim-both_cap_alphabetic]">{children}</span>}
    </label>
  );
}
