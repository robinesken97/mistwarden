// Added for Mistwarden on 2026-12-05.
// ============================================
// LibraryRow: one row of the Library's Creatures, Spells, Items and Tokens
//
// A button that opens the row (its details below it, `children`), drawn as a
// grid: the 40 px symbol | the name over line 2 | on Spells the type pill
// (school). Symbol and pill are centred on the name and line 2. No source
// pill (Robin 15.12.): a screen reader hears the source, the open row names it
// in full (SourceHint). Line 2: grey, regular weight,
// the value then the facts, each column as wide as the widest value the tab
// may show (useLibraryColumns), the rest of the line for what is left, a
// hairline in front of a column only where a value stands to its left
// (separators). Layout: index.css, .library-row. Content per tab:
// utils/libraryRowContent.ts and utils/libraryRowMeta.ts.
// ============================================

export { Avatar } from '@/components/common/Avatar';
import Unfold from '@/components/ui/Unfold';
import { Fragment, useContext, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { LIBRARY_SQUARE } from './LibraryScroll';
import { ArrowDown01, ArrowDown10, ArrowDownAZ, Shield, Sparkles, type LucideIcon } from 'lucide-react';
import { QueryClient, QueryClientContext, useQuery } from '@tanstack/react-query';
import { api } from '@/services/api';
import { useCampaign } from '@/contexts/CampaignContext';
import { itemSourceTitle, itemSymbol, itemType, LIBRARY_SORTS, pickSource, SCOPE_WORDS, shortSourceFilter, sourceGroups, sourceHead, type WeaponSide, type LibrarySort, type MetaPart, type RowLine, type RowSource, type RowType, type SourceGroup } from '@/utils/libraryRowContent';
import { FILTER_SCOPES, type SpellScopeName } from '@/utils/spells';
import DiceTerm from '@/components/ui/DiceTerm';
import { separators } from '@/utils/libraryRowMeta';
import IconButton from '@/components/ui/IconButton';
import { inkRef } from '@/components/ui/inkInset';
import Tooltip from '@/components/ui/Tooltip';
import { Hint } from '@/components/ui/Block';
import { SymbolDisc } from './TokenSymbol';
import { Select, type SelectProps } from '@/components/ui/Input';
import { FILTER_SET } from './LibraryControls';
import { optionalStorage } from '@/utils/optionalStorage';
import { VALUE_WORD } from '@/components/ui/AbilityWord';
import { cn } from '@/utils/cn';

/** The most cells a line 2 has (index.css sets a flex for each), and the gap between them in px. */
const MAX_CELLS = 5;
const CELL_GAP = 17;
const LINE_2 = 'library-row-l2 text-sm';
const TYPE_PILL = 'library-row-type text-[11px] leading-4 font-semibold tracking-[.02em]';

export interface LibraryRowProps {
  symbol: ReactNode;
  name: string;
  /** Where it comes from, for a screen reader only. */
  source: RowSource;
  /** Spells' type pill; these lists carry the class `library-rows-typed`. */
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
      <button type="button" aria-expanded={expanded} onClick={onToggle} className="library-row">
        <span className="library-row-symbol">{symbol}</span>
        <span className="library-row-name text-base leading-5 font-semibold">{name}</span>
        {typeLabel && <span className="sr-only">{typeLabel}</span>}
        {type && <span className={TYPE_PILL} style={{ '--type': type.color } as CSSProperties}>{type.label}</span>}
        <span className="sr-only">{source.label}</span>
        <span className={LINE_2}>
          {cells.map((cell, i) => <span key={i} data-sep={lines[i] || undefined}>{cell}</span>)}
        </span>
      </button>
      <Unfold open={expanded}>{children}</Unfold>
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
export function RarityRing({ item, className = 'size-10' }: { item: WeaponSide & { kind: string; rarity: string | null }; className?: string }) {
  const { label } = itemType(item.rarity);
  return (
    <Tooltip content={label}>
      <SymbolDisc {...itemSymbol(item.kind, item)} className={className} />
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
        <span className="library-row-name text-base leading-5 font-semibold">{name}</span>
        <span className="sr-only">{rarity}</span>
        <span className="library-row-price text-base">{price}</span>
        <span className="library-row-parts text-sm">
          {parts.map((part, i) => <span key={i}>{part}</span>)}
        </span>
      </button>
      <Unfold open={expanded}>{children}</Unfold>
    </li>
  );
}

/**
 * An item's meta parts (libraryRowContent.ts itemMeta) as nodes for a row's line 2: dice as a term (DiceTerm), a weapon's with its
 * damage type's symbol behind them, the type named in a hover tooltip and to a screen reader (a tap would open the row it sits in).
 * An armor's or shield's AC has its shield, charges the opened row's Charges symbol.
 */
export function metaNodes(parts: readonly MetaPart[]): ReactNode[] {
  return parts.map((part) => (part.damageType || /^\d*d\d+( ?[+-] ?\d+)?$/.test(part.text)
    ? <span className="whitespace-nowrap"><DiceTerm groups={[{ expression: part.text, type: part.damageType }]} size={18} tap={false} /></span>
    : /^AC \+?\d/.test(part.text) ? marked(Shield, part.text) : / charges?$/.test(part.text) ? marked(Sparkles, part.text) : part.text));
}

const WORD = '[text-box:trim-both_cap_alphabetic]';
// A part with a symbol or coin: as tall as the capitals, the symbol over both edges, so its word stands on the other parts' line
// (an inline-flex takes the symbol's bottom edge as its baseline and rose 2 px).
export const ICON_PART = 'flex h-[1cap] items-center whitespace-nowrap';
/** A second line's part with a symbol before its word: 18 px as the sheet's (rules §5), 14 where the sketch draws it small. `look`: null for the name of a state, which is no value. */
export const marked = (Icon: LucideIcon, word: ReactNode, size: keyof typeof MARK_INK = 'size-4.5', look: string | null = VALUE_WORD) => (
  <span className={cn(ICON_PART, 'gap-1.5')}><Icon ref={inkRef} className={cn(size, 'shrink-0', MARK_INK[size])} aria-hidden="true" /><span className={cn(WORD, look)}>{word}</span></span>
);
/** The drawing's own empty sides come off, so that 6 px of ink stand before the word whatever the symbol (ui/inkInset). */
const MARK_INK = {
  'size-4.5': 'ml-[calc(var(--ink-lead,0)*-1.125rem)] mr-[calc(var(--ink-tail,0)*-1.125rem)]',
  'size-3.5': 'ml-[calc(var(--ink-lead,0)*-.875rem)] mr-[calc(var(--ink-tail,0)*-.875rem)]',
} as const;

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
        <span className="library-row-name text-base leading-5 font-semibold">{name}</span>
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

/**
 * A role that cannot be changed, in a row's role slot (a member's DM, PC or SP): the closed ghost role picker's words without its
 * chevron, 16 px, 8 px in, 28 px high as the ghost picker counts in a row (never the row's height), on their cap height, so they stand on the picker's text line and column.
 */
export function RowPill({ full, className, children }: { /** The words in full, for a tooltip and a screen reader, when it shows a short form. */ full?: string; className?: string; children: ReactNode }) {
  return (
    <span title={full} className={cn('mr-auto inline-flex h-7 shrink-0 items-center pl-2 text-base text-ink', className)}>
      <span aria-hidden={full ? true : undefined} className="[text-box:trim-both_cap_alphabetic]">{children}</span>
      {full && <span className="sr-only">{full}</span>}
    </span>
  );
}

/** Where a tab's sort is kept, per device. */
export const librarySortKey = (tab: string) => `mistwarden.librarySort.${tab}`;

/** A tab's sort, kept per device, and the next one in turn (name, then the value lowest first, then highest first). */
export function useLibrarySort(tab: string): [LibrarySort, () => void, (to: LibrarySort) => void] {
  const [sort, setSort] = useState<LibrarySort>(() => {
    const kept = optionalStorage.getItem(librarySortKey(tab));
    return LIBRARY_SORTS.find((s) => s === kept) ?? 'name';
  });
  const pick = (to: LibrarySort) => {
    optionalStorage.setItem(librarySortKey(tab), to);
    setSort(to);
  };
  const next = () => pick(LIBRARY_SORTS[(LIBRARY_SORTS.indexOf(sort) + 1) % LIBRARY_SORTS.length]!);
  return [sort, next, pick];
}

/** The order in the list's first group head, after its count: `value` names what "up" and "down" go by ("CR", "Level"). */
export function LibrarySortSelect({ sort, onPick, value }: { sort: LibrarySort; onPick: (sort: LibrarySort) => void; value: string }) {
  const short = sort === 'name' ? 'A to Z' : sort === 'up' ? value : `${value}, high first`;
  return (
    <>
      <span aria-hidden="true" className="h-3.5 w-px bg-hairline" />
      <Select
        aria-label="Sort"
        value={sort}
        onChange={(e) => onPick(e.target.value as LibrarySort)}
        display={<span className="whitespace-nowrap">{short}</span>}
        className="-ml-2 -mr-3 -my-3 w-auto gap-1.5! text-sm! font-normal text-ink-muted!"
      >
        <option value="name">Name, A to Z</option>
        <option value="up">{value}, lowest first</option>
        <option value="down">{value}, highest first</option>
      </Select>
    </>
  );
}

const SORT_ICONS = { name: ArrowDownAZ, up: ArrowDown01, down: ArrowDown10 };

/** The sort button right of a tab's search field, as tall as the field (40 px, 44 on a touch screen): its icon and name say the sort in force, a press goes to the next. */
export function LibrarySortButton({ sort, onNext, value, className = LIBRARY_SQUARE }: { sort: LibrarySort; onNext: () => void; value: string; className?: string }) {
  const label = sort === 'name' ? 'Sort: name, A to Z' : `Sort: ${value}, ${sort === 'up' ? 'lowest' : 'highest'} first`;
  return (
    <IconButton
      icon={SORT_ICONS[sort]}
      label={label}
      title={label}
      active={sort !== 'name'}
      onClick={onNext}
      className={className}
    />
  );
}

/**
 * A filter select of a tab's filter row (LibraryFilterRow): a ghost select, 44 px, as
 * wide as its words, placed by the row (first flush left, middle centred, last
 * flush right). The closed select shows `short`: "CR", "Level", the choice
 * made ("Lv 3") in the same words, never with a tooltip.
 * The menu, the value a screen reader reads and the aria-label stay the full
 * words.
 * `widest`: the longest closed words it can show. Its slot is always as wide as the widest of them, so the row's hairlines
 * stay where they are whatever is chosen. On a phone too narrow for every slot the slots give way evenly, and a long value
 * reaches into its neighbour's free space.
 */
export function FilterSelect({ short, widest, plain, className, ...props }: SelectProps & { short: string; widest: readonly string[]; /** A choice that is always made (Options' category): never marked as a filter that narrows. */ plain?: boolean }) {
  // With `multiple` a list holding only '' (All sources) is nothing chosen.
  const set = !plain && (Array.isArray(props.value) ? props.value.some((v) => v !== '') : props.value !== undefined && props.value !== '');
  return (
    <div className="library-filter" data-set={set || undefined}>
      {/* Drawn by the stylesheet (attr), so no second copy of a word is in the page. */}
      {[...new Set(widest)].map((words) => <span key={words} aria-hidden="true" data-words={words} className={cn('library-filter-widest text-base', FILTER_SET)} />)}
      <Select {...props} display={<span className={cn('whitespace-nowrap', set && FILTER_SET)}>{short}</span>} className={cn('w-auto min-h-11! text-base!', className)} />
    </div>
  );
}

const NO_CLIENT = new QueryClient();

/** The campaign's books by source ("custom:tome"): the titles an administrator gave and their editions; empty while they load or if they cannot. */
export function useLibrarySources(campaignId: string | null): { titles: ReadonlyMap<string, string | null>; editions: ReadonlyMap<string, string> } {
  // A library rendered without a query client (some tests) shows the tags; the titles are a nicety.
  const client = useContext(QueryClientContext);
  const query = useQuery({ queryKey: ['campaign-sources', campaignId], queryFn: () => api.getCampaignSources(campaignId!), enabled: !!campaignId && !!client, retry: false }, client ?? NO_CLIENT);
  return useMemo(() => {
    const sources = query.data?.sources ?? [];
    return { titles: new Map(sources.map((s) => [s.tag, s.name] as const)), editions: new Map(sources.map((s) => [s.tag, s.edition] as const)) };
  }, [query.data]);
}

/** An open row's last line: its book's title in full, the SRD, the server or this campaign. */
export function SourceHint({ from }: { from: Parameters<typeof itemSourceTitle>[0] }) {
  const { titles } = useLibrarySources(useCampaign().campaign?.id ?? null);
  return <Hint>Source: <b className="font-semibold text-ink-secondary">{itemSourceTitle(from, titles)}</b></Hint>;
}

/** The longest tag the closed filter shows; a longer one would run into the next filter on a phone, and reads "Source 1". */
const TAG_MAX = 9;
/** From this many books on the menu has a search field. */
const SEARCH_FROM = 8;

/**
 * A tab's source filter: several choices in one menu (Robin 15.12.). "All sources", then the groups (sourceGroups; on Items
 * `states` after them), each under a head that checks or clears all of it. Nothing checked is every source. Closed: "Source",
 * the one pick's short word, else "Source" and the count.
 */
export function SourceFilter({ campaignId, scopes = FILTER_SCOPES, sources, states, picks, onPicks }: {
  campaignId: string | null;
  scopes?: readonly SpellScopeName[];
  /** The rows' sources, as stored; the imports among them are the books. */
  sources: Iterable<string>;
  states?: SourceGroup;
  picks: readonly string[];
  onPicks: (picks: string[]) => void;
}) {
  const { titles, editions } = useLibrarySources(campaignId);
  const groups = [...sourceGroups(scopes, sources, titles, editions), ...(states ? [states] : [])];
  const books = groups.filter((g) => !g.state && g.label !== 'Origin').flatMap((g) => g.choices);
  // What the menu shows checked: the picks, the heads of full groups, and All sources while no source is picked.
  const checked = [
    ...(pickSource(groups, picks, '').length === picks.length ? [''] : []), ...picks,
    ...groups.filter((g) => g.choices.every((c) => picks.includes(c.value))).map(sourceHead),
  ];
  const one = picks.length === 1 ? shortSourceFilter(picks[0], SCOPE_WORDS) : '';
  return (
    <FilterSelect
      aria-label="Source"
      multiple
      short={picks.length === 0 ? 'Source' : one && one.length <= TAG_MAX ? one : `Source ${picks.length}`}
      widest={['Source 20', ...new Set(books.map((b) => b.short).filter((tag) => tag.length <= TAG_MAX))]}
      value={checked}
      onChange={(e) => {
        const pressed = Array.from(e.target.options).find((o) => o.selected !== checked.includes(o.value));
        if (pressed) onPicks(pickSource(groups, picks, pressed.value));
      }}
      menuLook={{ compact: true, apart: true, inset: 12, align: 'end', ...(books.length >= SEARCH_FROM && { search: { label: 'Search sources', air: 12 } }) }}
    >
      <option value="">All sources</option>
      {groups.map((group) => (
        <Fragment key={group.label}>
          <option value={sourceHead(group)} data-head="">{group.label}</option>
          {group.choices.map((c) => <option key={c.value} value={c.value} data-short={c.short}>{c.label}</option>)}
        </Fragment>
      ))}
    </FilterSelect>
  );
}

/** Every value a tab's columns may show: line 2's fixed columns (the bold one first), and on Spells its pills. */
export interface LibraryColumns {
  line2: string[][];
  types?: string[];
  /** No longer drawn; the builder's lists still pass it (builder/libraryEntries.tsx). */
  sources?: string[];
}

/**
 * Sets the columns of the rows under the returned ref from every value the
 * tab may show, not the rows in sight, so a search or the next page leaves
 * them where they are: line 2's fixed columns (`--library-l2-0`, `-1`, ...; the
 * one after them the rest), the type pills' (`--library-type`). Measured in a hidden copy of the cells, once per set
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
    probe.remove();
    // Each cell's flex: the measured ones fixed (a cell after the first carries its 17 px gap as padding, for the hairline), the one after them
    // the rest, at least 6em. Cells that do not fit wrap to a clipped second line, so trailing columns drop whole (index.css, .library-row-l2).
    for (let i = 0; i <= MAX_CELLS; i++) {
      const flex = i < line2.length ? `0 0 ${line2[i] + (i > 0 ? CELL_GAP : 0)}px` : i === line2.length ? '1 1 6em' : null;
      if (flex) root.style.setProperty(`--library-l2-${i}`, flex);
      else root.style.removeProperty(`--library-l2-${i}`);
    }
    if (columns.types) root.style.setProperty('--library-type', `${type}px`);
    measured.current = { root, key };
  });
  return ref;
}
