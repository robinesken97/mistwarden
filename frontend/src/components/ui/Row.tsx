// Added for Mistwarden on 2026-12-14.
// ============================================
// Row: the one row of the app (Robin 14.12., "alles möglichst einheitlich bei
// den Zeilen"; ui-design-rules.md "ROWS – single source", mock-src/base.css
// ROWS). Every row kind is a thin wrapper of it: SettingsRow, BlockRow,
// Binary, the library rows (their CSS reads the same tokens), the inventory.
//
//   leading slot (a 40 px ring or icon, or none) | text block | trailing slots
//
// The text block is the title (16/20) over an optional second line (14/20
// muted), 12 px of ink apart, both cap-trimmed; leading and trailing slots are
// centred on it. 12 px of ink above and below every row; a filled trailing
// box keeps 12 px to the hairline from its frame and the row grows to fit.
// Hairlines: one over every row that follows a row, nowhere else (index.css
// ROWS). A group (RowGroup) starts with a hairline, 16 px of ink on both of its
// sides, then its sub-header, then 12 px to the first row's highest ink.
// Every length is a token in index.css (--row-*); nothing here is a literal.
// ============================================

import { useId, type HTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/utils/cn';
import { BlockHeader } from './Block';

export interface RowProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  /** The leading slot: a 40 px ring or symbol. With it the title is bold (a list row). */
  lead?: ReactNode;
  title: ReactNode;
  /** The second line: 14/20 muted, 12 px of ink under the title. */
  line?: ReactNode;
  /** The second line's id, for a control it describes. */
  lineId?: string;
  /** A status word ("Coming") at the start of the second line, a short hairline before the rest: no box over the capitals. */
  tag?: ReactNode;
  /** Pilot (rules "Small status tags", the open pill): a muted pill beside the title, overhanging its capitals as a BlockHeader's icon does. */
  pill?: ReactNode;
  /** The trailing slots: controls, a value, a status icon. */
  trailing?: ReactNode;
  /** The control under the text, 12 px of ink below it: 'always', or 'phone' (beside it from the tablet up). */
  stack?: 'always' | 'phone';
  /** A lone row inside a form or a block, whose own gaps space it: no row air. */
  flush?: boolean;
  /** The muted look of a row that is off (a ring at half strength, the title muted). */
  off?: boolean;
  as?: 'div' | 'li' | 'label';
  htmlFor?: string;
}

/** The title's and the second line's sizes, as classes (the touch rules read classes, never a stylesheet's sizes). */
export const ROW_TITLE = 'row-title text-base';
export const ROW_LINE = 'row-line text-sm';

/** The text block on its own, for a row whose markup is its own (a button row, a ROW div): title, then the second line (a tag first). */
export function RowText({ title, line, lineId, tag, pill }: { title: ReactNode; line?: ReactNode; lineId?: string; tag?: ReactNode; pill?: ReactNode }) {
  return (
    <span className="row-text">
      {pill
        // The pill's 20 px box overhangs the capitals by 4 px above and below (-my-1), so the title line keeps its height.
        ? <span className={cn(ROW_TITLE, 'flex items-center gap-2')}><span className="[text-box:trim-both_cap_alphabetic]">{title}</span><span className="-my-1 flex shrink-0">{pill}</span></span>
        : <span className={ROW_TITLE}>{title}</span>}
      {(line || tag) && <span id={lineId} className={ROW_LINE}>{tag && <span className={line ? 'row-line-tag row-line-tag-sep' : 'row-line-tag'}>{tag}</span>}{line}</span>}
    </span>
  );
}

export function Row({ lead, title, line, lineId, tag, pill, trailing, stack, flush, off, as: Tag = 'div', htmlFor, className, children, ...rest }: RowProps) {
  return (
    <Tag
      {...rest}
      {...(Tag === 'label' ? { htmlFor } : {})}
      className={cn('row', lead !== undefined && 'row-lead', stack === 'always' && 'row-stack', stack === 'phone' && 'row-stack-phone', flush && 'row-flush', off && 'row-off', className)}
    >
      {lead !== undefined && <span className="row-ring">{lead}</span>}
      <RowText title={title} line={line} lineId={lineId} tag={tag} pill={pill} />
      {trailing !== undefined && trailing !== null && trailing !== false && <span className="row-trail">{trailing}</span>}
      {children}
    </Tag>
  );
}

/**
 * A group of rows under a sub-header (accent 16/600, its count beside it). A group after a group starts with a hairline,
 * 16 px of ink on both sides of it; the first row comes 12 px of ink under the sub-header. No hairline over that row.
 */
/** Pilot (headings H): the sub-header's margin for an ink gap to the first row, whose own 12 px of air is above its ink. */
const SUB_GAP = { 12: '', 16: 'mb-1', 20: 'mb-2', 24: 'mb-3' } as const;

export function RowGroup({ title, count, as = 'section', headAs = 'h3', subSize, gap, className, children, ...rest }: {
  title?: ReactNode; count?: ReactNode; as?: 'section' | 'div'; headAs?: 'h3' | 'h4' | 'div'; className?: string; children: ReactNode;
  /** Pilot (headings H): the sub-header's size, its box its capitals (BlockHeader size). */
  subSize?: 16 | 18 | 20;
  /** Pilot (headings H): ink from the sub-header's baseline to the first row; left out, 12. */
  gap?: keyof typeof SUB_GAP;
} & HTMLAttributes<HTMLElement>) {
  const titleId = useId();
  const Tag = as;
  return (
    <Tag {...rest} aria-labelledby={title && as === 'section' ? titleId : undefined} className={cn('row-group', className)}>
      {title !== undefined && <BlockHeader as={headAs} id={titleId} tone="sub" count={count} size={subSize} className={cn('row-sub', gap && SUB_GAP[gap])}>{title}</BlockHeader>}
      {children}
    </Tag>
  );
}
