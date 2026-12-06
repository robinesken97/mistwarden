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
// the column stays so the type pills line up. Line 2: the bold value, then
// the facts, each column as wide as the widest value the tab may show
// (useLibraryColumns), the rest of the line for what is left. Nothing is cut
// off. Layout: index.css, .library-row. Content per tab:
// utils/libraryRowContent.ts.
// ============================================

import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ArrowDown01, ArrowDown10, ArrowDownAZ } from 'lucide-react';
import { importedSourceOptions, LIBRARY_SORTS, type LibrarySort, type RowLine, type RowSource, type RowType } from '@/utils/libraryRowContent';
import IconButton from '@/components/ui/IconButton';
import { Select, type SelectProps } from '@/components/ui/Input';
import { optionalStorage } from '@/utils/optionalStorage';
import { cn } from '@/utils/cn';

const LINE_2 = 'library-row-l2 text-[12.5px] leading-[18px]';
const TYPE_PILL = 'library-row-type text-[10.5px] leading-4 font-semibold tracking-[.02em]';
const SOURCE_PILL = 'library-row-source text-xs leading-[18px]';

export interface LibraryRowProps {
  symbol: ReactNode;
  name: string;
  source: RowSource;
  /** Spells' and Items' type pill; these lists carry the class `library-rows-typed`. */
  type?: RowType | null;
  line: RowLine;
  expanded: boolean;
  onToggle: () => void;
  /** Under the row while it is open. */
  children?: ReactNode;
  className?: string;
}

export default function LibraryRow({ symbol, name, source, type, line, expanded, onToggle, children, className }: LibraryRowProps) {
  return (
    <li className={cn('border-t border-ink/12 first:border-t-0', className)}>
      <button type="button" aria-expanded={expanded} onClick={onToggle} className={cn('library-row', source.own && 'library-row-own')}>
        <span className="library-row-symbol">{symbol}</span>
        <span className="library-row-name text-sm leading-5 font-semibold">{name}</span>
        {type && <span className={TYPE_PILL} style={{ '--type': type.color } as CSSProperties}>{type.label}</span>}
        {source.own ? <span className="sr-only">{source.label}</span> : <span className={SOURCE_PILL}>{source.label}</span>}
        <span className={LINE_2}>
          <b>{line.value}</b>
          {line.facts.map((fact, i) => <span key={i}>{fact}</span>)}
        </span>
      </button>
      {children}
    </li>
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

/** The sort button right of a tab's search field, as tall as the field (a 44 px target on a touch screen): its icon and name say the sort in force, a press goes to the next. */
export function LibrarySortButton({ sort, onNext, value }: { sort: LibrarySort; onNext: () => void; value: string }) {
  const label = sort === 'name' ? 'Sort: name, A to Z' : `Sort: ${value}, ${sort === 'up' ? 'lowest' : 'highest'} first`;
  return (
    <IconButton
      icon={SORT_ICONS[sort]}
      label={label}
      title={label}
      active={sort !== 'name'}
      onClick={onNext}
      // As tall as the search field beside it (its row stretches it), and as wide; IconButton's own size gives way.
      className="h-auto! w-[38px]! self-stretch pointer-coarse:w-11!"
    />
  );
}

/** Where a filter row turns to short labels: a row of two below 24rem, of three below 28rem. Whole class names, for Tailwind to find. */
const SHORT_BELOW = {
  sm: ['@max-sm:text-transparent', '@max-sm:flex'],
  md: ['@max-md:text-transparent', '@max-md:flex'],
} as const;

/**
 * A filter select of a tab's filter row, an `@container`. In a narrow row
 * (`shortBelow`) the closed select shows `short` over its own text, so the
 * row's selects fit side by side unclipped; the list, the value a screen
 * reader reads and the aria-label stay the full words.
 */
export function FilterSelect({ short, shortBelow = 'sm', className, ...props }: SelectProps & { short: string; shortBelow?: keyof typeof SHORT_BELOW }) {
  const [hideText, showShort] = SHORT_BELOW[shortBelow];
  return (
    <div className="relative min-w-0 flex-1">
      <Select {...props} className={cn('text-sm [&_optgroup]:text-ink [&_option]:text-ink', hideText, className)} />
      <span aria-hidden="true" className={cn('pointer-events-none absolute inset-y-0 left-2 right-8 hidden items-center overflow-hidden whitespace-nowrap text-sm text-ink', showShort)}>
        {short}
      </span>
    </div>
  );
}

/** A tab's source filter, its imports: all of them (`imported`), then each import's tag. */
export function ImportedSourceOptions({ sources }: { sources: Iterable<string> }) {
  return (
    <optgroup label="Imported">
      <option value="imported">All imported</option>
      {importedSourceOptions(sources).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </optgroup>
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
 * them where they are: line 2's fixed columns (`--library-l2`, the last
 * column the rest), the type and source pills' (`--library-type`,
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
      // A line 2 with the value in its own cell, so the cell's own rules (bold, right-aligned) apply.
      const text = cell === undefined ? box : box.appendChild(document.createElement(cell === 0 ? 'b' : 'span'));
      if (cell) box.prepend(...Array.from({ length: cell - 1 }, () => document.createElement('span')), document.createElement('b'));
      text.textContent = value;
      return Math.ceil(text.getBoundingClientRect().width);
    }));
    const line2 = columns.line2.map((values, i) => widest(LINE_2, values, i));
    const type = widest(TYPE_PILL, columns.types ?? []);
    const source = widest(SOURCE_PILL, columns.sources ?? []);
    probe.remove();
    root.style.setProperty('--library-l2', [...line2.map((w) => `${w}px`), 'minmax(0,1fr)'].join(' '));
    if (columns.types) root.style.setProperty('--library-type', `${type}px`);
    if (columns.sources) root.style.setProperty('--library-source', `${source}px`);
    measured.current = { root, key };
  });
  return ref;
}
