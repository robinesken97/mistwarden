// Added for Mistwarden on 2026-12-04.
// ============================================
// PanelHeader / SectionHeader: a title, its count, and the actions at the right
//
// PanelHeader is the side panel's top row (DesktopTable's): 52 px, the title
// in the heading face 16 px from the left, the actions 4 px from the right
// (the last is usually a borderless 40-px button whose icon then sits 16 px
// in), a line under it. SectionHeader is a group's label inside a panel (the
// Gallery's folders): small, semibold, muted. Both put the count in a pill
// of its own and take any node as actions, a portal target included.
// ============================================

import { cn } from '@/utils/cn';

interface HeaderProps {
  title: React.ReactNode;
  /** Shown in a pill after the title; 0 is shown, undefined is not. */
  count?: number;
  /** At the right edge, in a row 8 px apart. */
  actions?: React.ReactNode;
  className?: string;
}

function CountPill({ count }: { count: number }) {
  return <span className="shrink-0 rounded-full bg-ink/10 px-u8 py-0.5 text-xs font-medium tabular-nums text-ink-secondary">{count}</span>;
}

export function PanelHeader({ title, count, actions, className }: HeaderProps) {
  return (
    <div className={cn('flex h-13 shrink-0 items-center gap-u8 pl-u16 pr-u4 border-b border-ink/10', className)}>
      <h2 className="min-w-0 truncate font-heading text-xl font-bold text-brand-ink">{title}</h2>
      {count !== undefined && <CountPill count={count} />}
      {actions && <div className="ml-auto flex shrink-0 items-center gap-u8">{actions}</div>}
    </div>
  );
}

export function SectionHeader({ title, count, actions, className }: HeaderProps) {
  return (
    <div className={cn('flex min-h-8 items-center gap-u8', className)}>
      <h3 className="min-w-0 break-words text-xs font-semibold tracking-wide text-warm-gray">{title}</h3>
      {count !== undefined && <CountPill count={count} />}
      {actions && <div className="ml-auto flex shrink-0 items-center gap-u8">{actions}</div>}
    </div>
  );
}
