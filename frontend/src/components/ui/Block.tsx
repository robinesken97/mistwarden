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
// tone="sub": the sub-header one tier below (Robin 14.12.), a group label over
// rows or controls inside a block: the same box in the accent (brand-ink), no icon.
// Block: one block's parts (header, control, note), 12 px apart, ink to ink.
// BlockStack: blocks 24 px apart (three-tier rhythm, Robin 14.12.: 12 inside a group, 24 before the next).
// A group set apart by a hairline splits the 24: 12 above the line, 12 under it. Hint: 13/18 muted text; it keeps its line
// box and gives back the 4 px of air over its capitals and under its
// baseline, so it sits 12 px from the control above it, ink to ink.
// ============================================

import { isValidElement, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';

/** Words centred on their cap height (text-box; Safari 17 centres the line box). */
const CAP = '[text-box:trim-both_cap_alphabetic]';

export interface BlockHeaderProps {
  children: ReactNode;
  /** A lucide icon, or a symbol node at 20 px (StateIcon, DieIcon), in the accent. */
  icon?: LucideIcon | ReactNode;
  /** A quiet count or value at the header's end (muted, regular weight). */
  count?: ReactNode;
  /** The heading element; a `label` names a field. */
  as?: 'h3' | 'h4' | 'div' | 'label' | 'p';
  /** 'sub': a group label over rows or controls, in the accent and without an icon. */
  tone?: 'sub';
  htmlFor?: string;
  id?: string;
  className?: string;
}

export function BlockHeader({ children, icon, count, as: Tag = 'h3', tone, htmlFor, id, className }: BlockHeaderProps) {
  const Icon = icon && !isValidElement(icon) ? (icon as LucideIcon) : null;
  return (
    <Tag id={id} htmlFor={Tag === 'label' ? htmlFor : undefined} className={cn('m-0 flex h-3 items-center gap-2 font-body text-base leading-5 font-semibold', tone === 'sub' ? 'text-brand-ink' : 'text-ink', className)}>
      {Icon ? <Icon className="-my-1 size-5 shrink-0 text-brand-ink" aria-hidden="true" /> : icon ? <span aria-hidden="true" className="-my-1 grid size-5 shrink-0 place-items-center text-brand-ink">{icon as ReactNode}</span> : null}
      <span className={cn('min-w-0', CAP)}>{children}</span>
      {count !== undefined && <span className={cn('font-normal text-ink-muted', CAP)}>{count}</span>}
    </Tag>
  );
}

/** One block: its parts 12 px apart, ink to ink. */
export function Block({ children, className, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col gap-3', className)} {...rest}>{children}</div>;
}

/** Blocks 24 px apart, ink to ink. */
export function BlockStack({ children, className, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('flex flex-col gap-6', className)} {...rest}>{children}</div>;
}

/** A note under a control: 13/18 muted, its 4 px of air above and below given back, so the block's 12 px gap is measured from its ink. */
export function Hint({ children, className, id, as: Tag = 'p' }: { children: ReactNode; className?: string; id?: string; /** 'div' for block content (a rendered description). */ as?: 'p' | 'div' }) {
  return <Tag id={id} className={cn('-my-1 text-[13px] leading-[18px] text-ink-muted', className)}>{children}</Tag>;
}

// Mistwarden, 2026-12-14 (terrain mock, three-tier rhythm): the settings row inside a card.
/**
 * A settings row inside a card (mock `.srow`): the title 16 (a 12 px cap box) over a muted 13/18 line 10 px of ink
 * below, the control at the right centred on the text block, 12 px between them, 12 px above and below the row.
 * A filled 44 px control keeps the 12 px to the hairlines; a ghost select (no fill) overhangs the padding (-my-2.5 on it).
 */
export function BlockRow({ label, hint, hintId, children, className }: { label: ReactNode; hint?: ReactNode; hintId?: string; children?: ReactNode; className?: string }) {
  return (
    // A grid as the mock's .srow: the text block one cell, the control the other, centred on the whole block.
    <div data-block-row className={cn('grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 py-3', className)}>
      <div className="min-w-0">
        <div className="flex h-3 items-center text-base leading-5 text-ink"><span className={CAP}>{label}</span></div>
        {/* Its 18 px lines kept (whole pixels, wrapped or not), the air over its capitals and under its baseline given back (mock .srow .mt.w). */}
        {hint && <p id={hintId} className="mt-1.5 -mb-1 text-[13px] leading-[18px] text-ink-muted">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

/**
 * Settings rows one after another (BlockRow), a hairline between them. `ruleFirst`: one above the first too, as
 * under a note or a control (mock hairline rule a: every row has one, except the first right under a sub-header or
 * the tab line). `underHeader`: the first takes back the gap, so sub-header ink to row ink is 12 + 12. The last row's
 * padding is given back down to the gap, so what follows sits 12 px from the row's text. `gap`: the stack's own gap,
 * 12 in a Block, 8 in a rail card's body (cardParts RailCard), where a GroupHeading keeps 4 more of its own.
 */
export function BlockRows({ children, underHeader = false, ruleFirst = false, gap = 12, className }: { children: ReactNode; underHeader?: boolean; ruleFirst?: boolean; gap?: 8 | 12; className?: string }) {
  return (
    <div className={cn(
      'flex flex-col [&>*]:border-ink/12',
      ruleFirst ? '[&>*]:border-t' : '[&>*+*]:border-t',
      gap === 8 ? '-mb-2' : '-mb-3',
      underHeader ? '-mt-3' : ruleFirst && gap === 8 && 'mt-1',
      className,
    )}>
      {children}
    </div>
  );
}
