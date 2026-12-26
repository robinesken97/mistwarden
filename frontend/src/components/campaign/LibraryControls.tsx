// Added for Mistwarden on 2026-12-11.
// ============================================
// LibrarySearchRow, LibraryFilterRow, LibraryEmpty: what every Library tab
// draws the same, under its header
//
// A Library tab's top (LibrarySearch) is the first thing in its scrolling list
// (LibraryScroll's `head`): the 44 px search field with one "+" for new and
// imports, under it the filters, then the line the list starts under. LibrarySearchRow (field and square buttons) is Scenes' and keeps its look.
//
// The filter row (FilterSelect, in LibraryRow.tsx) is one track of equal parts
// with hairlines between them, a single filter as wide as its word; inside a
// dialog (`inline`, the pickers) it is ghost selects over the full width
// (index.css .library-filters).
//
// A tab's segment switch (Options) is the first thing in its scrolling list:
// the house's segmented track, each segment as wide as its label (not equal
// columns), 16 px in from the panel's edges; on a panel too narrow for all of them (320 px) the track scrolls sideways. Tabs of a tablist; the list
// under it is their tabpanel (`libraryPanelId`).
//
// The empty state is a centred icon with one line (and what to do about it).
// ============================================

import { Children, Fragment, useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { Plus, Search, type LucideIcon } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { SEGMENT_BUTTON, SEGMENT_OFF, SEGMENT_ON, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';
import { cn } from '@/utils/cn';
import { tabKeyTarget } from '@/utils/tabKeys';
import type { MenuAction, MenuItem } from '@/components/ui/menu';
import { ListSearch, PLUS_BUTTON } from './panelList';
import ScenesMenu from './ScenesMenu';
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
    <div className="shrink-0 border-b border-hairline px-4 py-3">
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

/** The one "+": it makes or imports at once where the tab has one such action, and opens a menu of them where it has more. */
function LibraryPlus({ add, imports = [] }: { add?: LibraryAdd; imports?: MenuAction[] }) {
  // The menu closes onto its button before a command runs: a form gets that button to hand focus back to.
  const actions: MenuAction[] = [
    ...(add ? [{ kind: 'command' as const, id: 'new', label: add.label, icon: Plus, run: () => add.run(document.activeElement as HTMLButtonElement) }] : []),
    ...imports,
  ];
  const [one] = actions;
  const plus = <Plus className="size-5" aria-hidden="true" />;
  if (!one) return null;
  if (actions.length > 1) {
    const items: MenuItem[] = add ? [one, { kind: 'separator', id: 'imports' }, ...imports] : actions;
    return <ScenesMenu label="Add or import" title="Add or import" items={items} buttonClassName={PLUS_BUTTON} buttonRef={add?.buttonRef}>{plus}</ScenesMenu>;
  }
  const busy = one.kind === 'command' && one.busy?.active ? one.busy.label : undefined;
  const label = busy ?? one.label;
  return (
    <button
      type="button"
      ref={add?.buttonRef}
      aria-label={label}
      title={label}
      disabled={!!busy}
      onClick={(e) => (add ? add.run(e.currentTarget) : one.kind === 'command' && one.run())}
      className={PLUS_BUTTON}
    >
      {plus}
    </button>
  );
}

/** A Library tab's top: the search field with its "+", and the filters under it. */
export function LibrarySearch({ noun, value, onChange, add, imports, filters, children }: Omit<LibrarySearchRowProps, 'lead' | 'count'> & { filters?: ReactNode }) {
  return (
    <ListSearch label={`Search ${noun}`} value={value} onChange={onChange} buttons={<>{children}<LibraryPlus add={add} imports={imports} /></>}>
      {filters && <div className="mt-3">{filters}</div>}
    </ListSearch>
  );
}

/** A filter's choice, where one is made: the accent ink, semibold. */
export const FILTER_SET = 'font-semibold text-brand-ink';

/**
 * Every Library tab's one filter row: its FilterSelects in one track of equal parts (`LibrarySearch` `filters`). Inside a dialog
 * they stand bare, a 28 px hairline in the middle of the free space between two slots' inks (FilterSelect `widest`).
 */
export function LibraryFilterRow({ children, inline = false }: { children: ReactNode; /** Inside a dialog (the pickers): no frame of its own, the dialog's edges are the row's. */ inline?: boolean }) {
  return (
    <div role="group" aria-label="Filters" className={inline ? 'library-filters' : 'library-filter-track [&_[role=combobox]]:min-h-10! [&_[role=combobox]]:text-sm!'}>
      {inline ? Children.toArray(children).map((child, i) => <Fragment key={i}>{i > 0 && <span aria-hidden="true" className="library-filters-line" />}{child}</Fragment>) : children}
    </div>
  );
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

/** What the last change did, or why it failed, on a line of its own over or under the search row. */
export function LibraryStatus({ message }: { message: { ok: boolean; text: string } | null }) {
  return message ? <p role="status" className={cn('mx-4 mt-3 text-sm', message.ok ? 'text-success-ink' : 'text-danger-ink')}>{message.text}</p> : null;
}

/** An opened row's action and its "...", at the row's end: side by side on a fill, 40 px as drawn (sketch bibliothek, .btn 54 x 40). */
export function OpenedRowActions({ children }: { children: ReactNode }) {
  return <span className="flex gap-2 [&>*]:h-10! [&>*]:min-h-0! [&>button:not([aria-haspopup])]:w-13.5! [&>[aria-haspopup=menu]]:size-10! [&>[aria-haspopup=menu]]:min-w-0! [&>[aria-haspopup=menu]]:bg-fill [&>[aria-haspopup=menu]]:text-ink">{children}</span>;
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
