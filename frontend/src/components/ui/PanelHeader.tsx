// Added for Mistwarden on 2026-12-04.
// ============================================
// PanelHeader: a title, its count, and the actions at the right
//
// PanelHeader is a side panel's top row: 52 px ('panel');
// the title (CARD_TITLE_CLASS) 16 px from the left and taking the room, then
// the count in a pill, then the actions, the last 16 px from the
// right edge (a 40-px button, 44 on touch), the edge the Library's toolbar and filter
// row end on; a line under it. It takes any node as actions, a portal target
// included. A group inside a panel has the group head (ui/Block BlockHeader).
//
// With an icon and a subtitle it is the tall header (2026-12-06): a 44 px
// tile with the icon, the title over a line about the panel, the
// count 10 px beside the title, then the actions; a line under it (18.12.). The Library and Scenes
// panels (SlideOverHeader) and every tab panel (DesktopTable) draw it.
// ============================================

import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';
import TitleTile from './TitleTile';

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
const CAP = '[text-box:trim-both_cap_alphabetic]';

/** A title's face (Robin 22.12.): the body face (so the font choice still works), bold, full ink; no heading face, no lilac. */
export const TITLE_FACE = 'font-body font-bold text-ink';
/** Every card, panel, prompt and dialog title: 20 px. Only the small floating card (PanelHeader size 'card') keeps 16. */
export const CARD_TITLE_CLASS = `${TITLE_FACE} text-xl`;

/** A count beside a title: one look in a panel's header and a group's. */
const COUNT_PILL = 'rounded-full bg-ink/10 px-u8 text-sm font-medium tabular-nums text-warm-gray';

/** A head under a phone sheet's handle: the handle takes 12 px, so 4 more put the tile 16 px from the card's edge. Its buttons lie over the handle's 44 px. */
export const UNDER_HANDLE = 'pt-1 [&_[data-head-actions]]:relative [&_[data-head-actions]]:z-20';
/** That handle's keyboard ring goes round its bar: round the 44 px it would cross the title. */
export const HANDLE_BAR_RING =
  'focus:outline-hidden focus-visible:[&>span]:ring-2 focus-visible:[&>span]:ring-brand focus-visible:[&>span]:ring-offset-2 focus-visible:[&>span]:ring-offset-surface';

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
  /** The head of a page's board (ui/PageFrame): a 40 px tile and the body's font smoothing, as the page sketches. */
  page?: boolean;
}

export function PanelHeader({ title, count, countLabel, actions, size = 'panel', titleId, className, icon: Icon, subtitle, rule = true, page = false }: PanelHeaderProps) {
  const Heading = page ? 'h1' : 'h2';
  if (Icon) {
    return (
      // The line under it closes every rail tab's head alike (Robin 18.12.); a head with a tab strip under it ends on the strip's line instead.
      <div className={cn('flex shrink-0 items-center gap-3 px-4 py-4 max-[350px]:has-[[data-head-actions]>:nth-child(3)]:gap-2 max-[374px]:has-[[data-head-actions]>:nth-child(2):last-child]:gap-2', rule && 'border-b border-hairline', className)}>
        {/* 44 px, as the approved frame sketch draws a panel's head (app-rahmen, 22.12.); a dialog's and a prompt's tile is 40. */}
        <TitleTile icon={Icon} className={page ? undefined : 'size-11!'} />
        {/* The approved frame sketches draw this head with the platform's own font smoothing, which is heavier than the body's on a Mac. */}
        {/* 2 px into the gap before the buttons, whose glyphs stand 12 px inside their boxes: as the phone sketch, the DM's line under "Handouts" (181 px) stays one line at 390. */}
        <div className={cn('-mr-0.5 flex min-h-10 max-[374px]:-mr-1 min-w-0 flex-1 flex-col justify-center gap-3', !page && '[-webkit-font-smoothing:auto] [-moz-osx-font-smoothing:auto]')}>
          <div className="flex items-center gap-2.5">
            <Heading id={titleId} className={cn(CARD_TITLE_CLASS, 'min-w-0 break-words leading-6', CAP)}>{title}</Heading>
            {/* A fixed 20 px pill, centred on the title's capitals; it overhangs them, so it adds no height. */}
            {count !== undefined && <span className={cn(COUNT_PILL, '-my-1 h-5 shrink-0 leading-5')} aria-label={countLabel}>{count}</span>}
          </div>
          {/* 12 px of ink under the title (ui-design-rules §1), as a dialog's head; a long line wraps, it is never cut. */}
          {subtitle != null && <p className={cn('break-words text-sm leading-5 text-ink-muted', CAP)}>{subtitle}</p>}
        </div>
        {/* 44 px boxes 4 px apart, as the frame sketch, also where the caller's button is 40. They take 40 px of height (-my-0.5), so they
            never decide the head's height: that is the tile, 16 px from the top and from the line under it.
            On the narrowest phones two or three of them close up, so that the line under the title stays one line; the tile's
            12 px to the title stay longer, as long as that line fits with them (the log's down to 346 px).
            The icon ones show the 32 px round their glyph, the last of them in the column of a dialog's X (index.css [data-head-actions]). */}
        {actions != null && <div data-head-actions="" className="-my-0.5 flex shrink-0 items-center gap-u4 [&>button]:size-11 max-[374px]:has-[>:nth-child(2)]:-mx-2 max-[374px]:has-[>:nth-child(2)]:gap-0">{actions}</div>}
      </div>
    );
  }
  return (
    <div className={cn('flex shrink-0 items-center border-b border-hairline', size === 'card' ? 'min-h-8 flex-wrap gap-u4 pb-u8' : 'min-h-13 gap-u8 px-u16', className)}>
      <h2 id={titleId} className={cn('break-words', size === 'card' ? `${TITLE_FACE} max-w-full grow shrink-0 text-base` : `${CARD_TITLE_CLASS} min-w-0 flex-1 py-u8`)}>{title}</h2>
      {count !== undefined && <span className={cn(COUNT_PILL, 'shrink-0 py-0.5')} aria-label={countLabel}>{count}</span>}
      {actions}
    </div>
  );
}
