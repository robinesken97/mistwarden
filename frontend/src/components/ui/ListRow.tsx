// Added for Mistwarden on 2026-12-04.
// ============================================
// ListRow: a picture, its name and facts beside it, its actions at the right
//
// After the Gallery's rows: the row is as tall as the thumbnail, the title
// line at its top with the actions (IconButtons) at the right edge, the meta
// line at its foot; without meta the title line is centred on the picture.
// The caller sizes the thumbnail (size-14, size-20, …); the row follows it.
// Nothing is truncated: a long title wraps beside the actions.
// ============================================

import { cn } from '@/utils/cn';

export interface ListRowProps {
  thumbnail: React.ReactNode;
  title: React.ReactNode;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  /** 'li' inside a list (the default), 'div' elsewhere. */
  as?: 'li' | 'div';
  className?: string;
}

export default function ListRow({ thumbnail, title, meta, actions, as: Tag = 'li', className }: ListRowProps) {
  return (
    <Tag className={cn('grid grid-cols-[auto_minmax(0,1fr)] gap-x-u12', className)}>
      <div className="shrink-0">{thumbnail}</div>
      <div className={cn('flex min-w-0 flex-col gap-u4', meta ? 'justify-between' : 'justify-center')}>
        <div className="flex min-h-8 items-center gap-u8 pointer-coarse:min-h-9">
          <div className="min-w-0 flex-1 break-words text-sm">{title}</div>
          {actions && <div className="flex shrink-0 items-center gap-u8">{actions}</div>}
        </div>
        {meta && <div className="min-w-0 text-xs text-ink-muted">{meta}</div>}
      </div>
    </Tag>
  );
}
