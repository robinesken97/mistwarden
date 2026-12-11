// Added for Mistwarden on 2026-12-11.
// ============================================
// LibrarySearchRow, LibraryFilterRow, LibraryEmpty: what every Library tab
// draws the same, under its header
//
// The search row is the one thing that stays put at the top of a tab: the
// field (40 px, 44 on a touch screen), then square buttons of the same
// height, always in the order Sort, "+", Import, each only where the tab has
// it. Scenes' folder toggle takes Sort's place. Named the same everywhere:
// "Search creatures", "New creature", "Import ...".
//
// The filter row is the first row of the tab's scrolling list
// (LibraryScroll), one flush row of equal-width selects (FilterSelect, in
// LibraryRow.tsx), 8 px apart.
//
// The empty state is a centred icon with one line (and what to do about it).
// ============================================

import type { ReactNode } from 'react';
import { Search, type LucideIcon } from 'lucide-react';
import { Input } from '@/components/ui/Input';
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
}

export function LibrarySearchRow({ noun, value, onChange, lead, add, imports, children }: LibrarySearchRowProps) {
  return (
    <div className="shrink-0 border-b border-moss-green/10 px-4 py-3">
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 z-10 size-[18px] -translate-y-1/2 text-stone-gray" aria-hidden="true" />
          <Input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={`Search ${noun}...`} aria-label={`Search ${noun}`} className="h-10 pl-10 text-sm" />
        </div>
        {lead}
        <LibraryActions add={add} imports={imports} />
        {children}
      </div>
    </div>
  );
}

/** A tab's filters: equal columns, one flush row, 8 px between, 12 px above and below. */
export function LibraryFilterRow({ children }: { children: ReactNode }) {
  return <div className="grid auto-cols-fr grid-flow-col gap-2 px-4 py-3">{children}</div>;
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
