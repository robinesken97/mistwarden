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
// BlockStack: blocks 24 px apart (three-tier rhythm, 14.12.: 12 inside a group, 24 before the next; a field after a field 24, too).
// A group set apart by a hairline splits the 24: 12 above the line, 12 under it. Hint: the one note under a control (.hint), 14/20 muted, cap-trimmed,
// so it sits 12 px from the control above it, ink to ink.
// ============================================

import { isValidElement, type ComponentType, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';
import { Row } from './Row';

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
  /** Pilot (headings H): the words' size; its box is then exactly their capitals (1cap), so the gaps around it are ink at any size. */
  size?: 16 | 18 | 20;
  /** Pilot (headings H): the words bold (700) instead of semibold. */
  bold?: boolean;
}

const SIZE = { 16: 'text-base', 18: 'text-lg', 20: 'text-xl' } as const;

export function BlockHeader({ children, icon, count, as: Tag = 'h3', tone, htmlFor, id, className, size, bold = false }: BlockHeaderProps) {
  const Icon = icon && !isValidElement(icon) ? (icon as LucideIcon) : null;
  // A sub-header's height is .row-sub's var(--row-sub) (index.css, outside the utilities layer), so a sized one sets that.
  const box = size ? (tone === 'sub' ? '[--row-sub:1cap]' : 'h-[1cap]') : 'h-3';
  return (
    <Tag id={id} htmlFor={Tag === 'label' ? htmlFor : undefined} className={cn('m-0 flex items-center gap-2 font-body leading-5', bold ? 'font-bold' : 'font-semibold', box, SIZE[size ?? 16], tone === 'sub' ? 'row-sub text-brand-ink' : 'text-ink', className)}>
      {Icon ? <Icon className="-my-1 size-5 shrink-0 text-brand-ink" aria-hidden="true" /> : icon ? <span aria-hidden="true" className="-my-1 grid size-5 shrink-0 place-items-center text-brand-ink">{icon as ReactNode}</span> : null}
      <span className={cn('min-w-0', CAP)}>{children}</span>
      {count !== undefined && <span className={cn('font-normal text-ink-muted', CAP)}>{count}</span>}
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

/** What a FactTile's symbol is: a lucide glyph, or one of the app's own glyph sets wrapped in a component that takes a class name and a size. */
export type FactSymbol = ComponentType<{ className?: string; size?: number; 'aria-hidden'?: boolean | 'true' }>;

/** Symbol on the cap band of its line (the same trick as LibraryRow INLINE_SYMBOL, 14 px). */
const FACT_SYMBOL = 'mr-2 inline-block size-3.5 shrink-0 text-ink-secondary [vertical-align:calc(.35em-7px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-7px)]';

/**
 * One fact on the sheet tiles' surface (no frame, not a button's fill): a 20 px symbol, what it is, the value under it. Two or more stand in a `FactTiles` grid, for a few numbers
 * that belong together and are read at a glance (what an archive holds). Labels stay on one line: keep them to one word.
 * `compact` (descriptions): for a tile that is half a narrow column. The 14 px symbol stands on the label's line, the value 14/20 under it, 12 px of ink between, 12 px inside the
 * tile; `wide` is two half tiles wide (a basis of 16rem: the whole row of a narrow column, one of two or three in a wide one).
 */
export function FactTile({ icon: Icon, label, value, compact = false, wide = false }: { icon: FactSymbol; label: string; value: ReactNode; compact?: boolean; wide?: boolean }) {
  if (compact) {
    return (
      <div className={cn('flex min-w-0 flex-col gap-3 rounded-xl bg-ink/5 p-3', wide ? 'grow basis-64' : 'grow basis-32')}>
        <Hint className="whitespace-nowrap"><Icon className={FACT_SYMBOL} size={14} />{label}</Hint>
        <div className={cn('min-w-0 text-sm leading-5 font-semibold text-ink [overflow-wrap:anywhere] [font-variant-numeric:lining-nums]', CAP)}>{value}</div>
      </div>
    );
  }
  return (
    <div className="flex min-w-0 items-center gap-3 rounded-xl bg-ink/5 p-4">
      <Icon className="size-5 shrink-0 text-brand-ink" aria-hidden="true" />
      <div className="min-w-0">
        <Hint>{label}</Hint>
        <p className="row-title mt-3 text-base font-bold text-ink">{value}</p>
      </div>
    </div>
  );
}

/** The grid of FactTiles: two columns, 12 px apart. `compact`: tiles wrap by their own width (two short ones in a narrow column, more in a wide one) and the tiles of a row stretch, so the grid is flush on both edges and no tile stands beside a hole. */
export function FactTiles({ children, compact = false }: { children: ReactNode; compact?: boolean }) {
  return <div className={compact ? 'flex flex-wrap gap-3' : 'grid grid-cols-2 gap-3'}>{children}</div>;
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
