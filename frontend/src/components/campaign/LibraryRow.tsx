// Added for Mistwarden on 2026-12-05.
// ============================================
// LibraryRow: one row of the Library's Creatures, Spells, Items and Tokens
//
// A button that opens the row (its details below it, `children`), drawn as a
// grid: the 30 px symbol | the name over line 2 | a book's source pill,
// centred on the symbol. The campaign's own entries have no pill, so their
// name and line 2 run on to the right edge (a screen reader still hears
// "Campaign"). Line 2: the bold value, then the facts, in columns as wide
// as the tab's widest value of each (useLine2Columns) but the last, which
// wraps. Nothing is cut off. The circle reaches from the name's capitals to
// line 2's baseline on a two-line row and is centred on a longer one
// (index.css, .library-row). Content per tab: utils/libraryRowContent.ts.
// ============================================

import { useLayoutEffect, useRef, type ReactNode } from 'react';
import type { RowLine, RowSource } from '@/utils/libraryRowContent';
import { cn } from '@/utils/cn';

export interface LibraryRowProps {
  symbol: ReactNode;
  name: string;
  source: RowSource;
  line: RowLine;
  expanded: boolean;
  onToggle: () => void;
  /** Under the row while it is open. */
  children?: ReactNode;
  className?: string;
}

export default function LibraryRow({ symbol, name, source, line, expanded, onToggle, children, className }: LibraryRowProps) {
  return (
    <li className={cn('border-t border-ink/12 first:border-t-0', className)}>
      <button type="button" aria-expanded={expanded} onClick={onToggle} className={cn('library-row', source.own && 'library-row-own')}>
        <span className="library-row-symbol">{symbol}</span>
        <span className="library-row-name text-sm leading-5 font-semibold">{name}</span>
        {source.own ? <span className="sr-only">{source.label}</span> : <span className="library-row-source text-xs leading-[18px]">{source.label}</span>}
        <span className="library-row-l2 text-[12.5px] leading-[18px]">
          {/* Each cell's text in a span of its own: the measure reads the text, not the column it sets. */}
          <b>{line.value && <span>{line.value}</span>}</b>
          {line.facts.map((fact, i) => <span key={i}>{fact && <span>{fact}</span>}</span>)}
        </span>
      </button>
      {children}
    </li>
  );
}

/**
 * Sets line 2's columns for the rows under the returned ref: each but the
 * last as wide as its widest text there, the last the rest. Measured after
 * every render, so a filtered or longer list is measured again; a list out
 * of sight (or a test's DOM) measures nothing and keeps what it had.
 */
export function useLine2Columns<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const widths: number[] = [];
    let cells = 0;
    for (const line of root.querySelectorAll('.library-row-l2')) {
      cells = Math.max(cells, line.children.length);
      Array.from(line.children).forEach((cell, i) => {
        const text = cell.firstElementChild;
        if (text) widths[i] = Math.max(widths[i] ?? 0, Math.ceil(text.getBoundingClientRect().width));
      });
    }
    if (!widths.some((w) => w > 0)) return;
    const columns = [...Array.from({ length: cells - 1 }, (_, i) => `${widths[i] ?? 0}px`), 'minmax(0,1fr)'].join(' ');
    if (root.style.getPropertyValue('--library-l2') !== columns) root.style.setProperty('--library-l2', columns);
  });
  return ref;
}
