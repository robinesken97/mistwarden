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
// sides, then its sub-header, then 16 px (--sub-gap) to the first row's highest ink.
// Every length is a token in index.css (--row-*); nothing here is a literal.
// ============================================

import { cloneElement, isValidElement, useId, type HTMLAttributes, type ReactNode } from 'react';
import { cn } from '@/utils/cn';
import type { LucideIcon } from 'lucide-react';
import { BlockHeader } from './Block';

export interface RowProps extends Omit<HTMLAttributes<HTMLElement>, 'title'> {
  /** The leading slot: a 40 px ring or symbol. With it the row is a list row (a one-line block is as tall as a two-line one). */
  lead?: ReactNode;
  title: ReactNode;
  /** The second line: 14/20 muted, 12 px of ink under the title. */
  line?: ReactNode;
  /** The second line's id, for a control it describes. */
  lineId?: string;
  /** A status word ("Always on") at the start of the second line, a short hairline before the rest: no box over the capitals. */
  tag?: ReactNode;
  /** Pilot (rules "Small status tags", the open pill): a muted pill beside the title, overhanging its capitals as a BlockHeader's icon does. */
  pill?: ReactNode;
  /** The trailing slots: controls, a value, a status icon. */
  trailing?: ReactNode;
  /** The leading slot holds a grip beside its picture: as wide as both, as high as every ring. */
  grip?: boolean;
  /** The last slot, a group of small icon buttons (p-1 round a 14 px icon, touch-target): at the row's end, 22 px each with a mouse and 44 px on a touch screen, the row staying one line. */
  actions?: ReactNode;
  /** The row's colour when it is active, pointed at or hovered, as `before:` classes: a rounded fill between the two hairlines, 4 px from each, reaching 8 px past the text line. */
  fill?: string;
  /** The control under the text, 12 px of ink below it: 'always', or 'phone' (beside it from the tablet up). */
  stack?: 'always' | 'phone';
  /** A lone row inside a form or a block, whose own gaps space it: no row air. */
  flush?: boolean;
  /** The muted look of a row that is off (a ring at half strength, the title muted). */
  off?: boolean;
  as?: 'div' | 'li' | 'label' | 'button';
  htmlFor?: string;
  /** With `as="button"`. */
  disabled?: boolean;
}

/** The title's and the second line's sizes, as classes (the touch rules read classes, never a stylesheet's sizes). */
export const ROW_TITLE = 'row-title text-base';
export const ROW_LINE = 'row-line text-sm';

/**
 * The title with its pill after the last word, both in one inline-block (a last word longer than the line still breaks inside it): WebKit breaks before an inline-flex box whatever a word
 * joiner says, so the pill would drop to a line of its own. A title that is no plain text (or a span of plain text) keeps the joiner.
 */
function TitleWithPill({ title, children }: { title: ReactNode; children: ReactNode }) {
  const wrapper = isValidElement<{ children?: ReactNode }>(title) && typeof title.props.children === 'string' ? title : null;
  const text = wrapper ? (wrapper.props.children as string) : typeof title === 'string' ? title : null;
  if (text === null) return <>{title}{'\u2060'}{children}</>;
  const cut = text.trimEnd().lastIndexOf(' ') + 1;
  const part = (t: string) => (wrapper ? cloneElement(wrapper, undefined, t) : t);
  return <>{cut > 0 && part(text.slice(0, cut))}<span className="inline-block max-w-full">{part(text.slice(cut))}{children}</span></>;
}

/** The text block on its own, for a row whose markup is its own (a button row, a ROW div): title, then the second line (a tag first). */
export function RowText({ title, line, lineId, tag, pill }: { title: ReactNode; line?: ReactNode; lineId?: string; tag?: ReactNode; pill?: ReactNode }) {
  return (
    <span className="row-text">
      {pill
        // The pill follows the name's last word in the same line: a wrapped name leaves it at its end, not at the row's side (index.css .row-pill).
        ? <span className={ROW_TITLE}><TitleWithPill title={title}><span className="row-pill">{pill}</span></TitleWithPill></span>
        : <span className={ROW_TITLE}>{title}</span>}
      {(line || tag) && <span id={lineId} className={ROW_LINE}>{tag && <span className={line ? 'row-line-tag row-line-tag-sep' : 'row-line-tag'}>{tag}</span>}{line}</span>}
    </span>
  );
}

export function Row({ lead, title, line, lineId, tag, pill, trailing, grip, actions, fill, stack, flush, off, as: Tag = 'div', htmlFor, className, children, ...rest }: RowProps) {
  return (
    <Tag
      // A row in a form is no submit button.
      {...(Tag === 'button' ? { type: 'button' } : {})}
      {...rest}
      {...(Tag === 'label' ? { htmlFor } : {})}
      className={cn('row', lead !== undefined && 'row-lead', grip && 'row-grip', fill !== undefined && `row-fill ${fill}`, stack === 'always' && 'row-stack', stack === 'phone' && 'row-stack-phone', flush && 'row-flush', off && 'row-off', className)}
    >
      {lead !== undefined && <span className="row-ring">{lead}</span>}
      <RowText title={title} line={line} lineId={lineId} tag={tag} pill={pill} />
      {trailing !== undefined && trailing !== null && trailing !== false && <span className="row-trail">{trailing}</span>}
      {actions && <span className="row-acts">{actions}</span>}
      {children}
    </Tag>
  );
}

/**
 * A group of rows under a group head (ui/Block BlockHeader tone="sub": line, word and count, line). 28 px of ink above
 * the head (index.css --grp-head), no other hairline between groups; the first row or control comes 16 px of ink under
 * it (--sub-gap), a note 12. `row-group-ruled`: a group without a head that a row's own hairline sets apart.
 */
export function RowGroup({ title, icon, count, end, note, as = 'section', headAs = 'h3', className, children, ...rest }: {
  title?: ReactNode; /** A lucide icon or a symbol node, as BlockHeader takes it. */ icon?: LucideIcon | ReactNode; count?: ReactNode; /** Beside the count, in the head's middle: a sort select. */ end?: ReactNode; as?: 'section' | 'div'; headAs?: 'h2' | 'h3' | 'h4' | 'div'; className?: string; children: ReactNode;
  /** A line on the whole group, under its sub-header: 14/20 muted. */
  note?: ReactNode;
} & Omit<HTMLAttributes<HTMLElement>, 'title'>) {
  const titleId = useId();
  const Tag = as;
  return (
    <Tag {...rest} aria-labelledby={title && as === 'section' ? titleId : undefined} className={cn('row-group', className)}>
      {title !== undefined && <BlockHeader as={headAs} id={titleId} tone="sub" icon={icon} count={count} end={end} size={16}>{title}</BlockHeader>}
      {note && <p className="group-note text-sm text-ink-muted">{note}</p>}
      {children}
    </Tag>
  );
}
