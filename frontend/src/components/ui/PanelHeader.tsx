// Added for Mistwarden on 2026-12-04.
// ============================================
// PanelHeader / SectionHeader: a title, its count, and the actions at the right
//
// PanelHeader is a side panel's top row, as DesktopTable's tab panels and the
// Scenes panel draw it: 52 px ('panel'), or 44 in the phone's dock ('dock');
// the title in the heading face 16 px from the left and taking the room, then
// the count in a pill as SectionHeader's, then the actions, the last 4 px from the
// right edge (usually a borderless 40-px button, whose icon then sits 16 px
// in); a line under it. SectionHeader is a group's label inside a panel, as
// the Gallery's folders: small, semibold, muted, its count in a pill. It can
// be the <summary> of a <details>. Both take any node as actions, a portal
// target included.
// ============================================

import { cn } from '@/utils/cn';

/** A count beside a title: one look in a panel's header and a group's. */
const COUNT_PILL = 'rounded-full bg-ink/10 px-u8 py-0.5 font-medium tabular-nums';

export interface PanelHeaderProps {
  title: React.ReactNode;
  /** Shown before the actions; 0 is shown, undefined is not. */
  count?: number;
  /** What the count counts, for screen readers ("3 scenes"). */
  countLabel?: string;
  /** At the right edge, 8 px apart, as given. */
  actions?: React.ReactNode;
  /**
   * 'panel' is the side column's 52-px row, 'dock' the phone dock's 44,
   * 'card' a small floating card's (Mapmaker): no inset of its own, as the
   * card's padding is its inset, and a 16-px title that is never cut: with
   * a wider heading font the actions wrap under it.
   */
  size?: 'panel' | 'dock' | 'card';
  /** The heading's id, for a dialog or region it names (aria-labelledby). */
  titleId?: string;
  className?: string;
}

export function PanelHeader({ title, count, countLabel, actions, size = 'panel', titleId, className }: PanelHeaderProps) {
  return (
    <div className={cn('flex shrink-0 items-center border-b border-ink/10', size === 'card' ? 'min-h-8 flex-wrap gap-u4 pb-u8' : cn('gap-u8 pl-u16 pr-u4', size === 'dock' ? 'h-11' : 'h-13'), className)}>
      <h2 id={titleId} className={cn('font-heading font-bold text-brand-ink', size === 'card' ? 'grow shrink-0 text-base' : 'min-w-0 flex-1 truncate text-xl')}>{title}</h2>
      {count !== undefined && <span className={cn(COUNT_PILL, 'shrink-0 text-xs text-warm-gray')} aria-label={countLabel}>{count}</span>}
      {actions}
    </div>
  );
}

export interface SectionHeaderProps {
  title: React.ReactNode;
  /** Shown in a pill after the title; 0 is shown, undefined is not. */
  count?: number;
  /** At the right edge, 8 px apart. */
  actions?: React.ReactNode;
  /** 'summary' when it opens and closes a <details>. */
  as?: 'div' | 'summary';
  className?: string;
}

export function SectionHeader({ title, count, actions, as: Tag = 'div', className }: SectionHeaderProps) {
  return (
    <Tag className={cn('flex items-center gap-u8 text-xs font-semibold tracking-wide text-warm-gray', Tag === 'summary' && 'touch-target cursor-pointer', className)}>
      {/* The body face, as the label was before it was a heading. */}
      <h3 className="min-w-0 break-words font-body">{title}</h3>
      {count !== undefined && <span className={COUNT_PILL}>{count}</span>}
      {actions && <div className="ml-auto flex shrink-0 items-center gap-u8">{actions}</div>}
    </Tag>
  );
}
