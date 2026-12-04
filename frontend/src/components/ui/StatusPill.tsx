// Added for Mistwarden on 2026-12-04.
// ============================================
// StatusPill: a state said in a pill, an icon before the words
//
// The campaign card's pill shape at 12 px (the badge-* utilities are 10 px,
// under the app's smallest text): muted for "off" states (Hidden from
// players), accent for "on" (Shown to everyone), danger for trouble. It is
// text, not a control; a pill that toggles is a CheckChip or a button.
// ============================================

import type { LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';

export type StatusPillTone = 'muted' | 'accent' | 'danger';

export interface StatusPillProps {
  tone?: StatusPillTone;
  icon?: LucideIcon;
  children: React.ReactNode;
  className?: string;
}

// Whole class names, so Tailwind finds them.
const TONE: Record<StatusPillTone, string> = {
  muted: 'bg-ink-muted/15 border-ink-muted/30 text-ink-secondary',
  accent: 'bg-warm-amber/15 border-warm-amber/30 text-accent-ink',
  danger: 'bg-danger/15 border-danger/30 text-danger-ink',
};

export default function StatusPill({ tone = 'muted', icon: Icon, children, className }: StatusPillProps) {
  return (
    <span className={cn('inline-flex h-6 shrink-0 items-center gap-u4 rounded-full border px-u8 text-xs font-medium', TONE[tone], className)}>
      {Icon && <Icon className="size-3.5 shrink-0" aria-hidden="true" />}
      {children}
    </span>
  );
}
