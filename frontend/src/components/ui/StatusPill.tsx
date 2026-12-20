// Added for Mistwarden on 2026-12-04.
// ============================================
// StatusPill: a state said in a pill, an icon before the words
//
// The scene card's state pill (Active, Preparing, Template): 20 px tall,
// 12-px semibold text, a 12-px icon. accent is filled (Active); the others
// are outlined on the paper colour: info (Preparing), brand (Template),
// muted for an "off" state, danger for trouble. It is text, not a control;
// a pill that toggles is a CheckChip or a button.
//
// size="md" (2026-12-14) is the approved chip of the mocks (`.fc`): 24 px,
// 12 px text, a 14 px symbol, the words on their cap band. One chip for
// formula terms ("Spell ability +3"), riders, reasons and what a token reads.
// Its tones: muted grey (a term), brand (accent outline: a feature, a rider),
// ok green (ready, maximised), warn yellow (used, a warning), danger red, soft
// the soft buttons' fill without a line (a chip that links somewhere). The
// icon is a lucide icon or any symbol node (DamageTypeIcon, StateIcon, DieIcon).
// ============================================

import { isValidElement, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';

export type StatusPillTone = 'accent' | 'info' | 'brand' | 'muted' | 'danger' | 'ok' | 'warn' | 'soft';

export interface StatusPillProps {
  tone?: StatusPillTone;
  /** A lucide icon, or a symbol node drawn as given (a DamageTypeIcon, StateIcon or DieIcon at 14 px). */
  icon?: LucideIcon | ReactNode;
  /** sm: the scene card's 20 px pill. md: the mocks' 24 px chip. */
  size?: 'sm' | 'md';
  children: React.ReactNode;
  className?: string;
}

// Whole class names, so Tailwind finds them.
const TONE: Record<StatusPillTone, string> = {
  accent: 'bg-brand text-brand-text',
  info: 'bg-paper text-info-ink ring-1 ring-inset ring-info-ink',
  brand: 'bg-paper text-brand-ink ring-1 ring-inset ring-brand-ink',
  muted: 'bg-paper text-ink-muted ring-1 ring-inset ring-ink-muted',
  danger: 'bg-paper text-danger-ink ring-1 ring-inset ring-danger-ink',
  ok: 'bg-paper text-success-ink ring-1 ring-inset ring-success-ink',
  warn: 'bg-paper text-warning-ink ring-1 ring-inset ring-warning-ink',
  soft: 'bg-fill text-ink-secondary',
};

// The chip (mock `.fc`): a 1 px line in the tone at half strength, a faint tint of it, the readable ink.
const CHIP_TONE: Record<StatusPillTone, string> = {
  accent: 'bg-brand text-brand-text ring-1 ring-inset ring-brand',
  info: 'bg-info/10 text-info-ink ring-1 ring-inset ring-info/50 light:bg-info/25 light:ring-info-ink',
  brand: 'text-brand-ink ring-1 ring-inset ring-brand/50 light:bg-brand/20 light:ring-brand-ink',
  muted: 'bg-ink/[.04] text-ink-secondary ring-1 ring-inset ring-ink/20 light:bg-ink/10 light:ring-ink-muted',
  danger: 'bg-danger/15 text-danger-ink ring-1 ring-inset ring-danger/50 light:bg-danger/25 light:ring-danger-ink',
  ok: 'bg-success/10 text-success-ink ring-1 ring-inset ring-success/50 light:bg-success/25 light:ring-success-ink',
  warn: 'bg-warning/15 text-warning-ink ring-1 ring-inset ring-warning/60 light:bg-warning/30 light:ring-warning-ink',
  // A chip that is a link (a sheet's feature group to its library entry): the soft buttons' fill, no line.
  soft: 'bg-fill font-medium text-ink-secondary',
};

/** Words on their cap band, beside a symbol (ui rules: every word beside an icon). */
const CAP = '[text-box:trim-both_cap_alphabetic]';

export default function StatusPill({ tone = 'muted', icon, size = 'sm', children, className }: StatusPillProps) {
  const md = size === 'md';
  const Icon = icon && !isValidElement(icon) ? (icon as LucideIcon) : null;
  // md: a lucide icon's 24-grid keyline leaves about 2 px of air left of its ink at 14 px, the word's right bearing about 1: the pair read
  // 0.5 to 0.75 px right of the pill's centre by ink (measured, WebKit, 4x). Trimming the icon's left edge by 1 px centres them within 0.25 px.
  const symbol = Icon ? <Icon className={md ? 'size-3.5 shrink-0 -ml-px' : 'w-3 h-3'} aria-hidden="true" /> : (icon as ReactNode);
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full text-xs',
        md ? 'h-6 shrink-0 gap-u4 whitespace-nowrap px-u8' : 'h-5 gap-u4 px-u8 font-semibold',
        (md ? CHIP_TONE : TONE)[tone],
        className,
      )}
    >
      {symbol}
      {md ? <span className={CAP}>{children}</span> : children}
    </span>
  );
}
