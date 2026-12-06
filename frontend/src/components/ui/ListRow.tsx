// Added for Mistwarden on 2026-12-04.
// ============================================
// ListRow: a picture, its name and facts beside it, its actions at the right
//
// The Gallery's row, cell for cell: beside the thumbnail and as tall as it,
// the title line at its top with the actions (IconButtons) at the right edge,
// 16 px after the title; the meta line (a StatusPill or a few words) in the
// middle; the footer (a row of pills) at its foot. On a touch screen the
// larger buttons leave too little room beside the picture, so the footer
// moves under both. The caller sizes the thumbnail (the Gallery's is size-20,
// size-14 on touch). Nothing is truncated: a long title wraps.
// The 6-px gap and the 3-px lift of the meta line are the Gallery's own,
// kept so that moving it here changes nothing on screen.
// ============================================

import { cn } from '@/utils/cn';

export interface ListRowProps {
  thumbnail: React.ReactNode;
  title: React.ReactNode;
  /** The second line, centred between the title line and the footer. */
  meta?: React.ReactNode;
  /** After the title, 8 px apart, as given. */
  actions?: React.ReactNode;
  /** At the foot: beside the picture with a mouse, under it on a touch screen. */
  footer?: React.ReactNode;
  /** 'li' inside a list (the default), 'div' elsewhere. */
  as?: 'li' | 'div';
  className?: string;
}

export default function ListRow({ thumbnail, title, meta, actions, footer, as: Tag = 'li', className }: ListRowProps) {
  return (
    <Tag
      className={cn(
        'grid grid-cols-[auto_minmax(0,1fr)] grid-rows-[minmax(2rem,auto)_minmax(0,1fr)_auto] gap-x-u12',
        'pointer-coarse:grid-rows-[minmax(2.25rem,auto)_1.25rem_auto] pointer-coarse:gap-y-1',
        className
      )}
    >
      {/* Every cell placed, so a row without meta keeps the footer at its foot. */}
      <div className="col-start-1 row-start-1 row-span-3 pointer-coarse:row-span-2">{thumbnail}</div>
      <div className="col-start-2 row-start-1 flex items-center gap-u8">
        <span className="mr-u8 min-w-0 flex-1 break-words text-sm">{title}</span>
        {actions}
      </div>
      {meta && <div className="relative -top-[3px] col-start-2 row-start-2 inline-flex items-center gap-1.5 self-center text-xs pointer-coarse:top-0">{meta}</div>}
      {footer && <div className="col-start-2 row-start-3 self-end pointer-coarse:col-start-1 pointer-coarse:col-span-2 pointer-coarse:mt-2">{footer}</div>}
    </Tag>
  );
}
