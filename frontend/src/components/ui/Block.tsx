// Added for Mistwarden on 2026-12-14.
// ============================================
// Block: the one section header and the one vertical rhythm of every card
// (Robin 14.12., round 7, approved on the heal-chip mock; mock-src/base.css
// `.shd`, `--r-in`, `--r-grp`).
//
// BlockHeader: 16/20 semibold ink, sentence case, a 20 px accent icon 8 px
// before it. Its box is one 12 px line with the capitals centred in it (whole
// pixels; a cap-trimmed 16 px line is 11.2 px), the icon overhangs it by 4 px
// above and below, so the gaps around it are measured from the ink.
// tone="sub": the group head (rules §2, Robin 22.12.): a hairline, the word centred (16/600 secondary ink), a
// hairline, over the full width; a symbol of the group's own in the accent before the word, a count or note after it.
// tone="menu": a menu's group head (MenuPanel and the phone's sheet): the word alone at the row's start, no lines.
// Block: one block's parts (header, control, note), 12 px apart, ink to ink.
// BlockStack: blocks 24 px apart (three-tier rhythm, 14.12.: 12 inside a group, 24 before the next; a field after a field 24, too).
// A group set apart by a hairline splits the 24: 12 above the line, 12 under it. Hint: the one note under a control (.hint), 14/20 muted, cap-trimmed,
// so it sits 12 px from the control above it, ink to ink.
// ============================================

import { isValidElement, type ReactNode, type Ref } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';
import { Row } from './Row';
import { INK_LEAD_HEAD, inkRef } from './inkInset';

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
const CAP = '[text-box:trim-both_cap_alphabetic]';

export interface BlockHeaderProps {
  children: ReactNode;
  /** A lucide icon, or a symbol node at 20 px (StateIcon, DieIcon), in the accent. */
  icon?: LucideIcon | ReactNode;
  /** A quiet count or value beside the words (muted, regular weight). */
  count?: ReactNode;
  /** A value at the header's right end, 14/600 (on a group head: beside the words, muted); it wraps to a line of its own, as a whole, when the line is too short. */
  end?: ReactNode;
  /** The heading element; a `label` names a field. */
  as?: 'h2' | 'h3' | 'h4' | 'div' | 'label' | 'p';
  /** 'sub': a group head over rows or controls, between two hairlines; 'menu': a group head inside a menu. */
  tone?: 'sub' | 'menu';
  htmlFor?: string;
  id?: string;
  className?: string;
  /** A group head that takes the focus (a form's title): the heading itself. */
  ref?: Ref<HTMLElement>;
  tabIndex?: number;
  /**
   * Pilot (headings H): the words' size; its box is then exactly their capitals (1cap), so the gaps around it are ink at any size.
   * 14 is the small group head of the sheet's head ("Abilities", "Saves"): muted regular words; a symbol node is cut to its ink, 12 px high.
   */
  size?: 14 | 16 | 18 | 20;
  /** Pilot (headings H): the words bold (700) instead of semibold. */
  bold?: boolean;
}

const SIZE = { 14: 'text-sm', 16: 'text-base', 18: 'text-lg', 20: 'text-xl' } as const;

export function BlockHeader({ children, icon, count, as: Tag = 'h3', tone, htmlFor, id, className, size, bold = false, end, ref, tabIndex }: BlockHeaderProps) {
  const Icon = icon && !isValidElement(icon) ? (icon as LucideIcon) : null;
  // A group head's symbol is 18 px, 6 px of ink from its word (the approved sheet sketch); a block head's is 20.
  const group = tone === 'sub';
  const small = group && size === 14;
  const symbol = Icon ? <Icon ref={inkRef} className={cn('-my-1 shrink-0', small ? 'size-[.8125rem] ml-[calc(var(--ink-lead,0)*-.8125rem)] mr-[calc(var(--ink-tail,0)*-.8125rem_-_.1875rem)] text-ink-muted' : group ? 'size-4.5 ml-[calc(var(--ink-lead,0)*-1.125rem)] mr-[calc(var(--ink-tail,0)*-1.125rem_-_.1875rem)] text-brand-ink' : cn('size-5 text-brand-ink', INK_LEAD_HEAD))} aria-hidden="true" /> : icon ? <span aria-hidden="true" className={cn('-my-1 flex shrink-0 items-center justify-center', small ? '-mr-0.5 h-3 text-ink-muted' : cn('text-brand-ink', group ? '-mr-0.5 size-4.5 *:size-4.5' : 'size-5'))}>{icon as ReactNode}</span> : null;
  if (group) {
    // The heading is the words and their count alone: what else stands with them (`end`: slots, a button) stays out of its name.
    return (
      <div className={cn('row-sub group-head font-body leading-5', small ? 'text-sm font-normal text-ink-muted' : 'text-base font-semibold text-ink-secondary', className)}>
        <span aria-hidden="true" className="group-line" />
        <span className="group-word">
          <Tag ref={ref as Ref<never>} tabIndex={tabIndex} id={id} htmlFor={Tag === 'label' ? htmlFor : undefined} className="m-0 flex min-w-0 items-center justify-center gap-2 font-body">
            {symbol}
            <span className={cn('min-w-0', CAP)}>{children}</span>
            {count !== undefined && <span className={cn('font-normal whitespace-nowrap text-ink-muted', CAP)}>{count}</span>}
          </Tag>
          {typeof end === 'string' || typeof end === 'number' ? <span className={cn('font-normal text-ink-muted', CAP)}>{end}</span> : end && <span className="-my-1 flex flex-wrap items-center justify-center gap-x-2 gap-y-3">{end}</span>}
        </span>
        <span aria-hidden="true" className="group-line" />
      </div>
    );
  }
  // A menu head's height is .row-sub's var(--row-sub) (index.css, outside the utilities layer), so a sized one sets that.
  const box = size ? (tone === 'menu' ? '[--row-sub:1cap]' : 'h-[1cap]') : 'h-3';
  // With `end` the box may grow to a second line (12 px between the lines): the unlayered .row-sub height is then replaced by its minimum.
  const wrap = end !== undefined;
  return (
    <Tag id={id} htmlFor={Tag === 'label' ? htmlFor : undefined} style={wrap ? { height: 'auto', minHeight: tone === 'menu' ? 'var(--row-sub)' : undefined } : undefined} className={cn('m-0 flex items-center gap-2 font-body leading-5', wrap && 'flex-wrap gap-y-3', bold ? 'font-bold' : 'font-semibold', box, SIZE[size ?? 16], tone === 'menu' ? 'row-sub text-ink-secondary' : 'text-ink', className)}>
      {symbol}
      <span className={cn('min-w-0', CAP)}>{children}</span>
      {count !== undefined && <span className={cn('font-normal text-ink-muted', wrap && 'whitespace-nowrap', CAP)}>{count}</span>}
      {end !== undefined && <span className={cn('ml-auto whitespace-nowrap text-sm leading-5 font-semibold', CAP)}>{end}</span>}
    </Tag>
  );
}

/** One block: its parts 12 px apart, ink to ink, 16 under a sub-header (index.css .block-col). `loose` (pilot, rules [C] field step): 16 px. */
export function Block({ children, className, loose = false, ...rest }: React.HTMLAttributes<HTMLDivElement> & { loose?: boolean }) {
  return <div className={cn('block-col flex flex-col', loose ? 'gap-4' : 'gap-3', className)} {...rest}>{children}</div>;
}

/** Blocks 24 px apart, ink to ink, a field after a field too (a field's last ink to the next label). */
export function BlockStack({ children, className, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('block-stack flex flex-col gap-6', className)} {...rest}>{children}</div>;
}

/** A note under a control: the one `.hint` (index.css: 14/20 muted, cap-trimmed), so the block's 12 px gap is measured from its ink. */
export function Hint({ children, className, id, role, as: Tag = 'p' }: { children: ReactNode; className?: string; id?: string; /** A message that appears after an action: 'status' for what was done, 'alert' for what failed. */ role?: 'status' | 'alert'; /** 'div' for block content (a rendered description). */ as?: 'p' | 'div' }) {
  return <Tag id={id} role={role} className={cn('hint text-sm text-ink-muted', className)}>{children}</Tag>;
}

/**
 * One fact on the sheet tiles' surface (no frame, not a button's fill): a 20 px symbol, what it is, the value under it. Two or more stand in a `FactTiles` grid, for a few numbers
 * that belong together and are read at a glance (what an archive holds). Labels stay on one line: keep them to one word.
 */
export function FactTile({ icon: Icon, label, value }: { icon: LucideIcon; label: string; value: ReactNode }) {
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-xl bg-ink/5 p-4">
      <Icon className="size-5 shrink-0 text-brand-ink" aria-hidden="true" />
      <div className="min-w-0">
        <Hint>{label}</Hint>
        <p className="row-title mt-3 text-base font-bold! text-ink">{value}</p>
      </div>
    </div>
  );
}

/** The grid of FactTiles: two columns, 12 px apart. */
export function FactTiles({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3">{children}</div>;
}

// Mistwarden, 2026-12-14 (terrain mock, three-tier rhythm): the settings row inside a card.
/**
 * A settings row inside a card: the app's one row (ui/Row, index.css ROWS), the control at the right centred on the
 * text block. A filled 44 px control keeps the 12 px to the hairlines; a ghost select (no fill) overhangs the padding.
 */
export function BlockRow({ label, hint, hintId, children, className }: { label: ReactNode; hint?: ReactNode; hintId?: string; children?: ReactNode; className?: string }) {
  return <Row data-block-row="" title={label} line={hint} lineId={hintId} trailing={children} className={className} />;
}

/**
 * Settings rows one after another (BlockRows) in a column with a 12 px gap (a Block, a BlockStack, a rail card's body):
 * the hairline rule of every row list (a line over every row after a row), and the first and last rows' air given back,
 * so the column's gap spaces the list like any other part; a sub-header above adds its own (index.css --sub-gap). `ruleFirst`:
 * a line above the first row too, as under a control. A list straight after a Hint has no line and stands 24 px of ink from it (index.css .hint + .row-list). `underTabs`: first in a card under its tab line.
 */
export function BlockRows({ children, ruleFirst = false, underTabs = false, className }: { children: ReactNode; ruleFirst?: boolean; underTabs?: boolean; className?: string }) {
  return (
    <div className={cn('row-list', ruleFirst && 'row-list-ruled', underTabs && 'row-list-tabs', className)}>
      {children}
    </div>
  );
}
