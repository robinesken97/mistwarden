// Added for Mistwarden on 2026-12-04.
// ============================================
// StatusPill: a state said in a pill, an icon before the words
//
// The scene card's state pill (Active, Preparing, Template): 20 px tall,
// 12-px semibold text, a 12-px icon. accent is filled (Active); the others
// are outlined on the paper colour: info (Preparing), brand (Template),
// muted for an "off" state, danger for trouble. It is text, not a control;
// a pill that toggles is a CheckChip or a button.
// ============================================

import type { LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';

export type StatusPillTone = 'accent' | 'info' | 'brand' | 'muted' | 'danger';

export interface StatusPillProps {
  tone?: StatusPillTone;
  icon?: LucideIcon;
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
};

export default function StatusPill({ tone = 'muted', icon: Icon, children, className }: StatusPillProps) {
  return (
    <span className={cn('inline-flex h-5 items-center gap-u4 rounded-full px-u8 text-xs font-semibold', TONE[tone], className)}>
      {Icon && <Icon className="w-3 h-3" aria-hidden="true" />}
      {children}
    </span>
  );
}
