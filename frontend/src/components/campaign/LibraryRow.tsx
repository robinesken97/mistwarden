// Added for Mistwarden on 2026-12-05.
// ============================================
// LibraryRow: one row of the Library's Creatures, Spells, Items and Tokens
//
// A button that opens the row (its details below it, `children`), drawn as a
// grid: the 40 px symbol | the name over line 2 | on Spells and Items the
// type pill (school, rarity) | a book's source pill. Symbol and pills are
// centred on the name and line 2. The campaign's own entries have no source
// pill (a screen reader still hears "Campaign"); on Creatures and Tokens
// their name and line 2 then run on to the right edge, on Spells and Items
// the column stays so the type pills line up. Line 2: grey, regular weight,
// the value then the facts, each column as wide as the widest value the tab
// may show (useLibraryColumns), the rest of the line for what is left, a
// hairline in front of a column only where a value stands to its left
// (separators). Layout: index.css, .library-row. Content per tab:
// utils/libraryRowContent.ts and utils/libraryRowMeta.ts.
// ============================================

import { useContext, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowDown01, ArrowDown10, ArrowDownAZ } from 'lucide-react';
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';
import { api } from '@/services/api';
import { useCampaign } from '@/contexts/CampaignContext';
import { importedSourceOptions, itemSymbol, itemType, LIBRARY_SORTS, type LibrarySort, type MetaPart, type RowLine, type RowSource, type RowType } from '@/utils/libraryRowContent';
import DamageTypeIcon, { damageTypeName } from '@/components/ui/DamageTypeIcon';
import { separators } from '@/utils/libraryRowMeta';
import IconButton from '@/components/ui/IconButton';
import Tooltip from '@/components/ui/Tooltip';
import { SymbolDisc } from './TokenSymbol';
import { Select, type SelectProps } from '@/components/ui/Input';
import { LIBRARY_SQUARE } from './LibraryScroll';
import { FILTER_SET } from './LibraryControls';
import { optionalStorage } from '@/utils/optionalStorage';
import { cn } from '@/utils/cn';

/** The most cells a line 2 has (index.css sets a flex for each), and the gap between them in px. */
const MAX_CELLS = 5;
const CELL_GAP = 16;
const LINE_2 = 'library-row-l2 text-sm';
const TYPE_PILL = 'library-row-type text-[11px] leading-4 font-semibold tracking-[.02em]';
const SOURCE_PILL = 'library-row-source text-xs leading-[26px]';

export interface LibraryRowProps {
  symbol: ReactNode;
  name: string;
  source: RowSource;
  /** Spells' and Items' type pill; these lists carry the class `library-rows-typed`. */
  type?: RowType | null;
  /** A type that has no pill (an item's rarity, shown by the symbol's ring), for a screen reader only. */
  typeLabel?: string;
  line: RowLine;
  expanded: boolean;
  onToggle: () => void;
  /** Under the row while it is open. */
  children?: ReactNode;
  className?: string;
}

export default function LibraryRow({ symbol, name, source, type, typeLabel, line, expanded, onToggle, children, className }: LibraryRowProps) {
  const cells = [line.value, ...line.facts];
  const lines = separators(cells);
  return (
    <li data-row-item="" className={className}>
      <button type="button" aria-expanded={expanded} onClick={onToggle} className={cn('library-row', source.own && 'library-row-own')}>
        <span className="library-row-symbol">{symbol}</span>
        <span className="library-row-name text-base leading-5 font-bold">{name}</span>
        {typeLabel && <span className="sr-only">{typeLabel}</span>}
        {type && <span className={TYPE_PILL} style={{ '--type': type.color } as CSSProperties}>{type.label}</span>}
        {source.own ? <span className="sr-only">{source.label}</span> : <span className={SOURCE_PILL}>{source.label}</span>}
        <span className={LINE_2}>
          {cells.map((cell, i) => <span key={i} data-sep={lines[i] || undefined}>{cell}</span>)}
        </span>
      </button>
      {children}
    </li>
  );
}

export interface ItemRowProps {
  symbol: ReactNode;
  name: string;
  /** Line 2 as whole parts (itemMeta, drawn by metaNodes). */
  parts: ReactNode[];
  /** The rarity's word, for a screen reader only: the ring shows it. */
  rarity: string;
  /** The price as plain text, or a <Price>; empty leaves the slot empty. */
  price: ReactNode;
  expanded: boolean;
  onToggle: () => void;
  /** Under the row while it is open. */
  children?: ReactNode;
}

/** An item's 40 px symbol, ringed in its rarity's colour: the ring is the rarity's only mark in a row, so it names it in a tooltip (the row names it to a screen reader, `rarity`). */
export function RarityRing({ kind, rarity, className = 'size-10' }: { kind: string; rarity: string | null; className?: string }) {
  const { label } = itemType(rarity);
  return (
    <Tooltip content={label}>
      <SymbolDisc {...itemSymbol(kind, rarity)} className={className} />
    </Tooltip>
  );
}

/**
 * An Items row, as the approved mockup draws it: the 40 px symbol (its ring the rarity) | the name over the meta line | the price as plain text,
 * right-aligned in a column of one width. No rarity pill and no source pill: the source is the last line of the open row. The meta line is whole
 * parts of natural width, the kind first, a hairline between two; a part that does not fit moves with its hairline to a second line (index.css,
 * .library-row-parts). Layout: index.css, .library-row-item.
 */
export function ItemRow({ symbol, name, parts, rarity, price, expanded, onToggle, children }: ItemRowProps) {
  return (
    <li data-row-item="">
      <button type="button" aria-expanded={expanded} onClick={onToggle} className="library-row library-row-item">
        <span className="library-row-symbol">{symbol}</span>
        <span className="library-row-name text-base leading-5 font-bold">{name}</span>
        <span className="sr-only">{rarity}</span>
        <span className="library-row-price text-base">{price}</span>
        <span className="library-row-parts text-sm">
          {parts.map((part, i) => <span key={i}>{part}</span>)}
        </span>
      </button>
      {children}
    </li>
  );
}

/** A symbol inline in 14/20 text, on its cap band (as AttacksList's damage types). */
export const INLINE_SYMBOL = 'mr-1 inline-block [vertical-align:calc(.35em-7px)] supports-[vertical-align:1cap]:[vertical-align:calc(.5cap-7px)]';

/**
 * An item's meta parts (libraryRowContent.ts itemMeta) as nodes for a row's line 2: a weapon's die with its damage type's symbol
 * before it, the type named in a hover tooltip and to a screen reader (a tap would open the row it sits in).
 */
export function metaNodes(parts: readonly MetaPart[]): ReactNode[] {
  return parts.map((part) => (part.damageType ? (
    <span className="whitespace-nowrap">
      {/* Named by role and label, not by hidden text: no text node but the die's sits on the line. */}
      <Tooltip content={damageTypeName(part.damageType)} className={INLINE_SYMBOL}>
        <span role="img" aria-label={damageTypeName(part.damageType)}><DamageTypeIcon type={part.damageType} size={14} /></span>
      </Tooltip>
      {part.text}
    </span>
  ) : part.text));
}

/** A trailing slot of a row: a fixed width, so each kind of control lines up in its own column; no node leaves it empty at that width. */
export interface RowSlot {
  /** In px. */
  width: number;
  node?: ReactNode;
  /** Pilot (owner 15.12.): the control centred in its slot (one column with a head's action), not at its right end. */
  center?: boolean;
}

export interface StaticLibraryRowProps extends Omit<React.LiHTMLAttributes<HTMLLIElement>, 'children'> {
  symbol: ReactNode;
  /** Text, or a node: a rider's die beside its name. */
  name: ReactNode;
  /** Line 2, grey; one short cell. */
  line?: string;
  /** Line 2 as whole parts with short hairlines between them (the key facts); a part that does not fit wraps whole. Instead of `line`. A part may be a node (an accent word, a damage type's symbol before its dice). */
  parts?: ReactNode[];
  /** The role slot: a node carrying the class `library-row-pill` or `library-row-role` (index.css places it). */
  pill?: ReactNode;
  /** The one 44 px action slot at the right (a ⋯ menu or an icon button); empty when nobody fills it, so the slot stays in its column. */
  action?: ReactNode;
  /** Trailing slots of fixed width, 12 px apart, centred on the text block, instead of `pill` and `action` (an effect row's Move and End, an inventory row's quantity and switch). */
  slots?: RowSlot[];
  /** A third line under line 2, 6 px below (an effect row's chips); symbol and slots centre on all three. With `slots` only. */
  extra?: ReactNode;
  /** Under the row, in the same list item: an opened row's details. */
  children?: ReactNode;
}

/**
 * A library row that is not a button: the symbol, the name over line 2 and
 * the role slot and one action slot at the right (index.css, .library-row-static). For
 * lists whose rows carry actions: the campaign settings' members and invitations.
 */
export function StaticLibraryRow({ symbol, name, line = '', parts, pill, action, slots, extra, className, children, ...li }: StaticLibraryRowProps) {
  return (
    <li data-row-item="" className={cn('library-row-static-li', className)} {...li}>
      <div
        className={cn('library-row library-row-static', slots && 'library-row-slots')}
        // In rem, so the slots grow with the text on a wide screen.
        // No slots (a row with no control): the name and line 2 run on to the right edge.
        style={slots?.length ? ({ '--slots': slots.map((slot) => `${slot.width / 16}rem`).join(' ') } as CSSProperties) : undefined}
      >
        <span className="library-row-symbol">{symbol}</span>
        <span className="library-row-name text-base leading-5 font-bold">{name}</span>
        {/* parts: [] is a row with no line 2 (a bare condition): the name centres on the symbol (index.css). */}
        {parts
          ? parts.length > 0 && <span className="library-row-parts text-sm">{parts.map((part, i) => <span key={i}>{part}</span>)}</span>
          : <span className={LINE_2}><span>{line}</span></span>}
        {slots && extra && <span className="library-row-extra">{extra}</span>}
        {slots
          ? slots.map((slot, i) => <span key={i} className="library-row-cell" style={{ gridColumn: i + 3, justifyContent: slot.center ? 'center' : undefined }}>{slot.node}</span>)
          : <>{pill}{action && <span className="library-row-slot">{action}</span>}</>}
      </div>
      {children}
    </li>
  );
}

/** A member's symbol in a library row: their initial in a brand-tinted circle (the campaign settings' members, the Gallery's players). */
export function Avatar({ name }: { name: string }) {
  return (
    <span aria-hidden="true" className="grid size-full place-items-center rounded-full bg-brand/18 font-bold text-brand-ink">
      <span className="uppercase [text-box:trim-both_cap_alphabetic]">{name[0] ?? '?'}</span>
    </span>
  );
}

/**
 * A role that cannot be changed, in a row's role slot (a member's DM, PC or SP): the closed ghost role picker's words without its
 * chevron, 16 px, 8 px in, 28 px high as the ghost picker counts in a row (never the row's height), on their cap height, so they stand on the picker's text line and column.
 */
export function RowPill({ full, children }: { /** The words in full, for a tooltip and a screen reader, when it shows a short form. */ full?: string; children: ReactNode }) {
  return (
    <span title={full} className="mr-auto inline-flex h-7 shrink-0 items-center pl-2 text-base text-ink">
      <span aria-hidden={full ? true : undefined} className="[text-box:trim-both_cap_alphabetic]">{children}</span>
      {full && <span className="sr-only">{full}</span>}
    </span>
  );
}

/** Where a tab's sort is kept, per device. */
export const librarySortKey = (tab: string) => `mistwarden.librarySort.${tab}`;

/** A tab's sort, kept per device, and the next one in turn (name, then the value lowest first, then highest first). */
export function useLibrarySort(tab: string): [LibrarySort, () => void] {
  const [sort, setSort] = useState<LibrarySort>(() => {
    const kept = optionalStorage.getItem(librarySortKey(tab));
    return LIBRARY_SORTS.find((s) => s === kept) ?? 'name';
  });
  const next = () => {
    const to = LIBRARY_SORTS[(LIBRARY_SORTS.indexOf(sort) + 1) % LIBRARY_SORTS.length];
    optionalStorage.setItem(librarySortKey(tab), to);
    setSort(to);
  };
  return [sort, next];
}

const SORT_ICONS = { name: ArrowDownAZ, up: ArrowDown01, down: ArrowDown10 };

/** The sort button right of a tab's search field, as tall as the field (40 px, 44 on a touch screen): its icon and name say the sort in force, a press goes to the next. */
export function LibrarySortButton({ sort, onNext, value }: { sort: LibrarySort; onNext: () => void; value: string }) {
  const label = sort === 'name' ? 'Sort: name, A to Z' : `Sort: ${value}, ${sort === 'up' ? 'lowest' : 'highest'} first`;
  return (
    <IconButton
      icon={SORT_ICONS[sort]}
      label={label}
      title={label}
      active={sort !== 'name'}
      onClick={onNext}
      className={LIBRARY_SQUARE}
    />
  );
}

/** Words centred on their cap height, for each cell of FilterSelect's `widest` grid (the select's own trim does not reach into a grid). */
const CAP_TRIM = '[text-box:trim-both_cap_alphabetic]';

/**
 * A filter select of a tab's filter row (LibraryFilterRow): a ghost select as
 * wide as its words, placed by the row (first flush left, middle centred, last
 * flush right). The closed select shows `short`: "CR", "Level", the choice
 * made ("Lv 3") in the same words.
 * The menu, the value a screen reader reads and the aria-label stay the full
 * words.
 *
 * Opt-in (the source-filter mock, /dev/source-filter): `widest`, every word the
 * closed select may show, so it keeps the widest one's width whatever it shows
 * (the row does not move); `tip`, a tooltip on the closed select. With
 * `multiple`, an empty list is "nothing chosen".
 */
export function FilterSelect({ short, widest, tip, className, ...props }: SelectProps & { short: string; widest?: string[]; tip?: string }) {
  // The words and box of FilterBar's segments (LibraryControls FILTER_SEGMENT): 16 px, 44 px tall; a choice made in the accent ink.
  const set = Array.isArray(props.value) ? props.value.length > 0 : props.value !== undefined && props.value !== '';
  const words = <span className={cn('whitespace-nowrap', set && FILTER_SET)}>{short}</span>;
  // The words shown and, hidden in the same grid cell, every other the select may show (semibold, the wider weight): the cell is the widest's.
  const display = widest ? (
    <span className="grid">
      {/* At the cell's end, beside the chevron, as the select stands at the row's end (the Source filter is the last). */}
      <span className={cn('col-start-1 row-start-1 justify-self-end whitespace-nowrap', CAP_TRIM, set && FILTER_SET)}>{short}</span>
      {widest.map((w) => <span key={w} aria-hidden="true" className={cn('invisible col-start-1 row-start-1 whitespace-nowrap font-semibold', CAP_TRIM)}>{w}</span>)}
    </span>
  ) : words;
  const select = <Select {...props} display={display} className={cn('w-auto min-h-11! text-base!', className)} />;
  return (
    <div className="relative min-w-0">
      {/* Never wraps: a long value reaches into its neighbour's free space, as FilterBar's segments. */}
      {tip ? <Tooltip content={tip} side="bottom">{select}</Tooltip> : select}
    </div>
  );
}

const NO_CLIENT = new QueryClient();

/** The books' titles an administrator gave, by source ("custom:tome"); empty while they load or if they cannot. */
export function useSourceTitles(campaignId: string | null): ReadonlyMap<string, string | null> {
  // A library rendered without a query client (some tests) shows the tags; the titles are a nicety.
  const client = useContext(QueryClientContext);
  const query = useQuery({ queryKey: ['campaign-sources', campaignId], queryFn: () => api.getCampaignSources(campaignId!), enabled: !!campaignId && !!client, retry: false }, client ?? NO_CLIENT);
  return useMemo(() => new Map((query.data?.sources ?? []).map((s) => [s.tag, s.name] as const)), [query.data]);
}

/** A tab's source filter, its imports: all of them (`imported`), then the books under "Books" by title, each with its tag. */
export function ImportedSourceOptions({ sources }: { sources: Iterable<string> }) {
  const titles = useSourceTitles(useCampaign().campaign?.id ?? null);
  return (
    <>
      <option value="imported">All imported</option>
      <optgroup label="Books">
        {importedSourceOptions(sources, titles).map((o) => <option key={o.value} value={o.value} data-short={o.short} data-hint={o.label === o.short ? undefined : o.short}>{o.label}</option>)}
      </optgroup>
    </>
  );
}

/** Every value a tab's columns may show: line 2's fixed columns (the bold one first), and on Spells and Items its pills. */
export interface LibraryColumns {
  line2: string[][];
  types?: string[];
  sources?: string[];
}

/**
 * Sets the columns of the rows under the returned ref from every value the
 * tab may show, not the rows in sight, so a search or the next page leaves
 * them where they are: line 2's fixed columns (`--library-l2-0`, `-1`, ...; the
 * one after them the rest), the type and source pills' (`--library-type`,
 * `--library-source`). Measured in a hidden copy of the cells, once per set
 * of values and list element: a panel that closes draws its list anew on the
 * next open, and that one needs them too. A list out of sight (or a test's
 * DOM) measures nothing and tries again on the next render.
 */
export function useLibraryColumns<T extends HTMLElement>(columns: LibraryColumns) {
  const ref = useRef<T>(null);
  const measured = useRef<{ root: T; key: string } | null>(null);
  const key = JSON.stringify(columns);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || (measured.current?.root === root && measured.current.key === key)) return;
    const probe = document.createElement('div');
    probe.className = 'library-row-probe';
    probe.setAttribute('aria-hidden', 'true');
    root.append(probe);
    // A list out of sight, or a test's DOM, lays nothing out: try again on the next render.
    const sample = probe.appendChild(document.createElement('span'));
    sample.textContent = 'M';
    if (sample.getBoundingClientRect().width === 0) {
      probe.remove();
      return;
    }
    sample.remove();
    const widest = (className: string, values: string[], cell?: number) => Math.max(0, ...values.map((value) => {
      const box = probe.appendChild(document.createElement('span'));
      box.className = className;
      // A line 2 with the value in its own cell, at its place (the cell's own rules, e.g. an item's price in figures of one width, apply).
      const text = cell === undefined ? box : box.appendChild(document.createElement('span'));
      if (cell) box.prepend(...Array.from({ length: cell }, () => document.createElement('span')));
      text.textContent = value;
      return Math.ceil(text.getBoundingClientRect().width);
    }));
    const line2 = columns.line2.map((values, i) => widest(LINE_2, values, i));
    const type = widest(TYPE_PILL, columns.types ?? []);
    const source = widest(SOURCE_PILL, columns.sources ?? []);
    probe.remove();
    // Each cell's flex: the measured ones fixed (a cell after the first carries its 16 px gap as padding, for the hairline), the one after them
    // the rest, at least 6em. Cells that do not fit wrap to a clipped second line, so trailing columns drop whole (index.css, .library-row-l2).
    for (let i = 0; i <= MAX_CELLS; i++) {
      const flex = i < line2.length ? `0 0 ${line2[i] + (i > 0 ? CELL_GAP : 0)}px` : i === line2.length ? '1 1 6em' : null;
      if (flex) root.style.setProperty(`--library-l2-${i}`, flex);
      else root.style.removeProperty(`--library-l2-${i}`);
    }
    if (columns.types) root.style.setProperty('--library-type', `${type}px`);
    if (columns.sources) root.style.setProperty('--library-source', `${source}px`);
    measured.current = { root, key };
  });
  return ref;
}
