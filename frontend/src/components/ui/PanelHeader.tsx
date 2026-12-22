// Added for Mistwarden on 2026-12-04.
// ============================================
// PanelHeader / SectionHeader: a title, its count, and the actions at the right
//
// PanelHeader is a side panel's top row: 52 px ('panel');
// the title in the heading face 16 px from the left and taking the room, then
// the count in a pill as SectionHeader's, then the actions, the last 16 px from the
// right edge (a 40-px button, 44 on touch), the edge the Library's toolbar and filter
// row end on; a line under it. SectionHeader is a group's label inside a panel, as
// the Gallery's folders: small, semibold, muted, its count in a pill. It can
// be the <summary> of a <details>. Both take any node as actions, a portal
// target included.
//
// With an icon and a subtitle it is the tall header (2026-12-06): a 40 px
// tile with the icon, the title in 21 px over a line about the panel, the
// count 10 px beside the title, then the actions; a line under it (18.12.). The Library and Scenes
// panels (SlideOverHeader) and every tab panel (DesktopTable) draw it.
// ============================================

import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';
import TitleTile from './TitleTile';

/** A small card's title: the heading face, bold, 16 px (PanelHeader size 'card', and the settings cards' titles). */
export const CARD_TITLE_CLASS = 'font-heading text-base font-bold text-brand-ink';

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
   * 'panel' is the side column's 52-px row, 'card' a small floating card's (Mapmaker): no inset of its own, as the
   * card's padding is its inset, and a 16-px title that is never cut: with
   * a wider heading font the actions wrap under it.
   */
  size?: 'panel' | 'card';
  /** The heading's id, for a dialog or region it names (aria-labelledby). */
  titleId?: string;
  className?: string;
  /** The tall header: the icon in a TitleTile before the title, the subtitle under it if given (size is then unused). */
  icon?: LucideIcon;
  /** The line under the title in the tall header (words, or inline parts with their symbols: "[DEX] save [target] DC 15"). */
  subtitle?: ReactNode;
  /** The tall header's line under it; false where a tab strip under it carries the line. */
  rule?: boolean;
}

export function PanelHeader({ title, count, countLabel, actions, size = 'panel', titleId, className, icon: Icon, subtitle, rule = true }: PanelHeaderProps) {
  if (Icon) {
    return (
      // The line under it closes every rail tab's head alike (Robin 18.12.); a head with a tab strip under it ends on the strip's line instead.
      <div className={cn('flex shrink-0 items-center gap-3 px-4 py-4', rule && 'border-b border-hairline', className)}>
        <TitleTile icon={Icon} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2.5">
            <h2 id={titleId} className="min-w-0 break-words font-heading text-[21px] leading-[23px] font-bold text-brand-ink">{title}</h2>
            {/* A fixed 20 px pill, centred on the title's line. */}
            {count !== undefined && <span className="h-5 shrink-0 rounded-full bg-ink/10 px-u8 text-xs leading-5 font-medium tabular-nums text-warm-gray" aria-label={countLabel}>{count}</span>}
          </div>
          {subtitle != null && <p className="mt-0.5 -mb-[5px] truncate text-[13px] leading-[15px] text-ink-secondary">{subtitle}</p>}
        </div>
        {/* The X is 44 px, the tile 40: its box hangs 2 px past the line so the head stays 40 px tall, the tile 16 px from the top and from the line under it. */}
        {actions != null && <div className="-my-0.5 flex shrink-0 items-center">{actions}</div>}
      </div>
    );
  }
  return (
    <div className={cn('flex shrink-0 items-center border-b border-hairline', size === 'card' ? 'min-h-8 flex-wrap gap-u4 pb-u8' : 'h-13 gap-u8 px-u16', className)}>
      <h2 id={titleId} className={size === 'card' ? cn(CARD_TITLE_CLASS, 'grow shrink-0') : 'min-w-0 flex-1 truncate font-heading text-xl font-bold text-brand-ink'}>{title}</h2>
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
