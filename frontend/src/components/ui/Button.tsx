// ============================================
// Button — the shared button primitive
//
// Variants map 1:1 onto the cozy button styles that previously lived as
// `.btn-*` classes in index.css, so migrating `<button className="btn-primary">`
// to `<Button>` is visually a no-op. Extra classes passed via `className`
// are appended verbatim.
//
// `loading` renders the standard spinner and disables the button — new code
// should prefer it over hand-rolling `<Loader2 className="animate-spin"/>`.
// ============================================

import { forwardRef } from 'react';
import { Loader2, type LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'soft' | 'soft-accent' | 'soft-ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  /** Visual style. Default 'primary'. */
  variant?: ButtonVariant;
  /** 'md' is the natural size baked into the variant styles. */
  size?: ButtonSize;
  /** Shows the standard spinner and disables the button. */
  loading?: boolean;
  /** Optional leading lucide icon. Hidden while `loading` shows the spinner. */
  icon?: LucideIcon;
  /** Square icon-only button — requires `aria-label`. */
  iconOnly?: boolean;
}

const VARIANT_CLASSES: Record<Exclude<ButtonVariant, 'soft' | 'soft-accent' | 'soft-ghost'>, string> = {
  primary: 'btn-primary',
  secondary: 'btn-secondary',
  danger: 'btn-danger',
  // Ghost is new with this component — quiet toolbar/inline actions.
  // Theme tokens only, so it follows every theme.
  ghost:
    'bg-transparent text-ink px-4 py-2 rounded-ui font-medium ' +
    'hover:bg-surface transition-colors duration-200 ' +
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
};

// Mistwarden (2026-12-14), style B's one button (mock `.btn`): soft filled, no
// border, one 44 px height whatever the pointer, radius 10, 14 px semibold with a mouse and 16 on touch (the sketches),
// 16 px a side, an icon 8 px before the words, the words on their cap band.
// soft is every Cancel, Done, Use, End, Move or Give; soft-ghost a Cancel beside a block header; soft-accent the main
// action of a card or dialog. `size` does not apply to them.
const SOFT = 'inline-flex h-11 items-center justify-center gap-2 rounded-[10px] px-4 text-sm pointer-coarse:text-base font-semibold whitespace-nowrap';
const SOFT_VARIANTS: Partial<Record<ButtonVariant, string>> = {
  // The fills of btn-secondary and btn-primary, written out: a custom utility and these would be ordered by the stylesheet.
  soft: `${SOFT} bg-fill text-ink hover:bg-fill-on transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand`,
  // The mock's `.btn.gh`: the soft button's shape with no fill, grey words (a Cancel beside a block header).
  'soft-ghost': `${SOFT} bg-transparent text-ink-secondary hover:bg-fill hover:text-ink transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand`,
  'soft-accent': `${SOFT} bg-accent text-accent-text hover:bg-accent-hover transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent`,
};
/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
const CAP = '[text-box:trim-both_cap_alphabetic]';

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'text-sm px-3! py-1.5!',
  md: '', // natural padding from the variant styles
  lg: 'text-lg px-6! py-3!',
};

/** The soft button's look, for a link that is drawn as one. */
export const SOFT_LINK = SOFT_VARIANTS.soft!;

const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'primary',
    size = 'md',
    loading = false,
    icon: Icon,
    iconOnly = false,
    className,
    children,
    disabled,
    ...rest
  },
  ref
) {
  if (import.meta.env.DEV && iconOnly && !rest['aria-label'] && !rest['aria-labelledby']) {
    console.warn('[Button] iconOnly buttons need an aria-label for screen readers.');
  }

  // The main button off is grey, not pale lilac; while it loads it keeps its lilac.
  const grey = disabled && !loading && (variant === 'primary' || variant === 'soft-accent') && 'disabled:bg-fill disabled:text-ink-muted disabled:cursor-not-allowed';
  const soft = SOFT_VARIANTS[variant];
  if (soft) {
    return (
      <button
        ref={ref}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        className={cn(soft, iconOnly && 'w-11 px-0!', 'touch-target', grey || 'disabled:opacity-60 disabled:cursor-not-allowed', className)}
        {...rest}
      >
        {loading ? <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" /> : Icon ? <Icon className="size-4 shrink-0" aria-hidden="true" /> : null}
        {typeof children === 'string' || typeof children === 'number' ? <span className={CAP}>{children}</span> : children}
      </button>
    );
  }

  return (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        VARIANT_CLASSES[variant as Exclude<ButtonVariant, 'soft' | 'soft-accent' | 'soft-ghost'>],
        SIZE_CLASSES[size],
        iconOnly && 'p-2!',
        // 44 by 44 for a finger on a touch screen, a mouse's size elsewhere.
        // An icon passed as a child is a block, which the wider box would
        // leave at its left; the `icon` prop's is inline and centred anyway.
        // A regular one is 40 to 42 pixels tall, and as narrow as its icon
        // when its words hide on a phone (Documents' Read).
        size !== 'lg' && 'touch-target',
        // Mistwarden (2026-11-24): centred for every pointer, since the box
        // can be wider than icon plus padding with a mouse too.
        iconOnly && '[&>svg]:mx-auto',
        grey || 'disabled:opacity-50 disabled:cursor-not-allowed',
        className
      )}
      {...rest}
    >
      {loading ? (
        <Loader2 className={cn('w-4 h-4 animate-spin', iconOnly ? 'block mx-auto' : 'inline-block mr-2')} aria-hidden="true" />
      ) : Icon ? (
        // Mistwarden, 2026-11-27: alone, a block, which the button centres both ways;
        // inline it sat on the text baseline, 2 px under the middle of a 44 px box.
        <Icon className={cn('w-4 h-4', iconOnly ? 'block mx-auto' : 'inline-block mr-2')} aria-hidden="true" />
      ) : null}
      {children}
    </button>
  );
});

export default Button;
