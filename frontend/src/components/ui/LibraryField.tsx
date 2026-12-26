// Added for Mistwarden on 2026-12-14.
// ============================================
// LibraryField: a field that shows the spell or item picked from the Library
// (its ringed symbol, its name, one meta line of key facts) and opens the
// shared picker (LibraryPicker's PickerDialog) on a press. Mock: base.css
// `.fsel` with the round-7 values: a grid of the 40 px symbol | name over the
// meta line | a 20 px chevron, 12 px apart, at least 60 px tall, the fill of
// every input, radius 12, 12 px in at the right. `ghost` drops the fill and
// the left inset, so the symbol starts on the text edge of the header above it
// (move-tele's spell field, `.fsel.gsx`). Nothing picked: the placeholder in
// the muted ink, no symbol.
//
// Used for "From spell", "Effect or spell", a teleport spell, a trigger's
// effect and an item's base armor (night briefs B14).
// ============================================

import { forwardRef, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/utils/cn';

export interface LibraryFieldProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** The picked entry's ringed symbol (SymbolDisc at 40 px); left out while nothing is picked. */
  symbol?: ReactNode;
  /** The picked entry's name; left out while nothing is picked. */
  name?: string;
  /** Its key facts, whole, with short hairlines between them ("Level 3", "15 ft"; a damage type with its symbol). */
  parts?: ReactNode[];
  /** What the field shows while nothing is picked ("Choose a spell"). */
  placeholder: string;
  /** No fill, the symbol on the text edge (a field under a section header in a map card). */
  ghost?: boolean;
}

const LibraryField = forwardRef<HTMLButtonElement, LibraryFieldProps>(function LibraryField(
  { symbol, name, parts = [], placeholder, ghost = false, className, ...rest },
  ref,
) {
  const picked = !!name;
  return (
    <button
      ref={ref}
      type="button"
      aria-haspopup="dialog"
      className={cn(
        // Rows: 1fr | name | line 2 | 1fr, as .library-row's: the 40 px symbol spans them all, so what it needs beyond the text goes to the 1fr rows, not into the gap between name and line 2.
        'library-field grid min-h-15 w-full grid-cols-[2.5rem_minmax(0,1fr)_1.25rem] grid-rows-[minmax(0,1fr)_auto_auto_minmax(0,1fr)] content-center items-center gap-x-3 rounded-xl py-2 pr-3 text-left',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:cursor-not-allowed disabled:opacity-50',
        ghost ? 'pl-0 hover:bg-fill' : 'bg-fill pl-2.5 hover:bg-fill-on',
        className,
      )}
      {...rest}
    >
      {picked ? (
        <>
          <span className="col-start-1 row-span-4 row-start-1 size-10 self-center">{symbol}</span>
          <span className="col-start-2 row-start-2 text-base leading-5 font-semibold text-ink [overflow-wrap:break-word] [text-box:trim-both_cap_alphabetic]">{name}</span>
          {parts.length > 0 && <span className="library-row-parts text-sm">{parts.map((part, i) => <span key={i}>{part}</span>)}</span>}
        </>
      ) : (
        <span className="col-span-2 col-start-1 row-span-4 row-start-1 text-base leading-5 text-ink-muted [text-box:trim-both_cap_alphabetic]">{placeholder}</span>
      )}
      <ChevronRight className="col-start-3 row-span-4 row-start-1 size-5 text-ink-muted" aria-hidden="true" />
    </button>
  );
});

export default LibraryField;
