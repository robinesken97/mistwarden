// Added for Mistwarden on 2026-12-11.
// ============================================
// LibrarySearchRow, LibraryFilterRow, LibraryEmpty: what every Library tab
// draws the same, under its header
//
// The search row is the one thing that stays put at the top of a tab: the
// field (40 px, 44 on a touch screen; style B: the one fill, no border), then square buttons of the same
// height, always in the order Sort, "+", Import, each only where the tab has
// it. Scenes' folder toggle takes Sort's place. Named the same everywhere:
// "Search creatures", "New creature", "Import ...".
//
// The filter row is the first row of the tab's scrolling list
// (LibraryScroll): ghost selects (FilterSelect, in LibraryRow.tsx) over the
// full width, the first flush left, the last flush right with its chevron on
// the edge, a short hairline between two, a full one under the row (index.css
// .library-filters).
//
// A tab's segment switch (Options) is the first thing in its scrolling list:
// the house's segmented track, each segment as wide as its label (not equal
// columns), 16 px in from the panel's edges; on a panel too narrow for all of them (320 px) the track scrolls sideways. Tabs of a tablist; the list
// under it is their tabpanel (`libraryPanelId`).
//
// The empty state is a centred icon with one line (and what to do about it).
// ============================================

import { Children, Fragment, useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Search, type LucideIcon } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { SEGMENT_BUTTON, SEGMENT_OFF, SEGMENT_ON, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';
import { cn } from '@/utils/cn';
import { tabKeyTarget } from '@/utils/tabKeys';
import type { MenuAction } from '@/components/ui/menu';
import { LibraryActions, type LibraryAdd } from './LibraryScroll';

export interface LibrarySearchRowProps {
  /** What the field searches, plural and lower case: "creatures" gives "Search creatures". */
  noun: string;
  value: string;
  onChange: (value: string) => void;
  /** Sort's place: the tab's sort button, or Scenes' folder toggle. */
  lead?: ReactNode;
  add?: LibraryAdd;
  imports?: MenuAction[];
  /** Out of sight, such as an import's file input. */
  children?: ReactNode;
  /** The hits, shown at the field's right end (the Gallery's); none where it is left out. */
  count?: number;
}

export function LibrarySearchRow({ noun, value, onChange, lead, add, imports, children, count }: LibrarySearchRowProps) {
  return (
    <div className="shrink-0 border-b border-moss-green/10 px-4 py-3">
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-[18px] -translate-y-1/2 text-stone-gray" aria-hidden="true" />
          <Input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={`Search ${noun}`} aria-label={`Search ${noun}`} className={cn('h-10 border-transparent pl-10 text-sm', count !== undefined && 'pr-10')} />
          {count !== undefined && (
            <span role="status" aria-label={`${count} ${noun} found`} className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-sm tabular-nums text-ink-muted [text-box:trim-both_cap_alphabetic]">{count}</span>
          )}
        </div>
        {lead}
        <LibraryActions add={add} imports={imports} />
        {children}
      </div>
    </div>
  );
}

/** A filter's choice, where one is made: the accent ink, semibold. */
export const FILTER_SET = 'font-semibold text-brand-ink';

/**
 * Every Library tab's one filter row: its FilterSelects, 4 px under the search row's line and 4 px over its own, which the list
 * starts under. Between two filters a 28 px hairline, in the middle of the free space between their slots' inks (FilterSelect
 * `widest`), so it stands at one place whatever is chosen.
 */
export function LibraryFilterRow({ children, inline = false }: { children: ReactNode; /** Inside a dialog (the pickers): no frame of its own, the dialog's edges are the row's, and a lone filter stands flush left. */ inline?: boolean }) {
  const filters = (
    <div role="group" aria-label="Filters" className={cn('library-filters', inline && 'library-filters-start')}>
      {Children.toArray(children).map((child, i) => <Fragment key={i}>{i > 0 && <span aria-hidden="true" className="library-filters-line" />}{child}</Fragment>)}
    </div>
  );
  return inline ? filters : <div className="border-b border-(--row-rule) px-4 py-1">{filters}</div>;
}

/** A list with nothing to show: the icon, one line, and under it what to do about it. */
export function LibraryEmpty({ icon: Icon, title, children }: { icon: LucideIcon; title: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <Icon className="mb-2 size-8 text-brand-ink/30" aria-hidden="true" />
      <p className="text-sm text-stone-gray">{title}</p>
      {children}
    </div>
  );
}

/** The id of the tabpanel `LibrarySegments` controls, for the list under it. */
export const libraryPanelId = (switchId: string) => `${switchId}-panel`;

/** A tab's segment switch: tabs sized to their labels in the house's track; the arrows, Home and End move along and choose. */
export function LibrarySegments<T extends string>({ label, id, value, options, onChange }: {
  label: string;
  id: string;
  value: T;
  options: ReadonlyArray<readonly [T, string]>;
  onChange: (value: T) => void;
}) {
  const base = useId();
  const tabId = (v: string) => `${base}-${v}`;
  const strip = useRef<HTMLDivElement>(null);
  // The strip scrolls where it is too narrow: the chosen tab is in sight.
  useEffect(() => {
    const track = strip.current;
    const tab = track?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!track || !tab) return;
    const t = track.getBoundingClientRect();
    const b = tab.getBoundingClientRect();
    if (b.right > t.right) track.scrollLeft += b.right - t.right + 4;
    else if (b.left < t.left) track.scrollLeft -= t.left - b.left + 4;
  }, [value]);
  const onKeyDown = (e: KeyboardEvent) => {
    const next = tabKeyTarget(e.key, options.findIndex(([v]) => v === value), options.length);
    if (next === null) return;
    e.preventDefault();
    onChange(options[next][0]);
    requestAnimationFrame(() => document.getElementById(tabId(options[next][0]))?.focus());
  };
  return (
    <div className="px-4 pt-3">
      <div ref={strip} role="tablist" aria-label={label} onKeyDown={onKeyDown} className={cn('flex overflow-x-auto', SEGMENT_TRACK, 'gap-0.5!')}>
        {options.map(([v, text]) => {
          const on = v === value;
          return (
            <button
              key={v}
              id={tabId(v)}
              type="button"
              role="tab"
              aria-selected={on}
              aria-controls={libraryPanelId(id)}
              tabIndex={on ? 0 : -1}
              onClick={() => onChange(v)}
              className={cn(SEGMENT_BUTTON, 'min-w-max! shrink-0 flex-auto whitespace-nowrap px-1.5! text-[0.8125rem]!', on ? SEGMENT_ON : SEGMENT_OFF)}
            >
              {text}
            </button>
          );
        })}
      </div>
    </div>
  );
}
