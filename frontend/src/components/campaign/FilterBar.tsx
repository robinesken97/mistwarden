// Added for Mistwarden on 2026-12-13.
// ============================================
// FilterBar: a Library tab's filters as one row of ghost selects
//
// As the approved mockup draws it (mock-overview library panel, Robin 14.12.):
// three ghost selects (words and a chevron, no frame) in equal columns over
// the full width, the first flush left, the middle centred, the last flush
// right with its chevron on the edge (index.css .library-filters), as
// FilterSelect. Unset, a segment shows its name ("Kind"); set, its value in
// the accent ink, semibold, the name for a screen reader. A choice with a long
// name (an import's title) shows its short word (the tag) here, the full name
// in the list and the title. Words never wrap or cut: a segment is as wide as its words and may reach into
// its neighbour's free space (a centred or end-aligned item overflows its track). The open segment
// is filled as an open Select is.
//
// A segment opens the app's one menu (MenuPanel, as a Select's), as wide as the bar: one row per
// choice, a dot where the choice has a colour, a check at the right on the
// chosen one. One choice; the first row ("All rarities", value '') clears the
// filter. Escape, a click outside or Tab closes it; the arrows, Home and End
// move along the rows.
// ============================================

import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { CAP } from '@/components/ui/SettingsBlocks';
import { MenuPanel } from '@/components/ui/MenuPanel';
import { cn } from '@/utils/cn';
import { FILTER_ROW, FILTER_ROW_PAD, FILTER_SEGMENT, FILTER_SET } from './LibraryControls';

export interface FilterChoice {
  value: string;
  label: string;
  /** The word the closed segment shows, where the list's is longer ("Changed" for "Changed here"). */
  short?: string;
  /** A colour for the row's dot (a rarity's). */
  color?: string;
  /** The muted word at the row's right in the list (a book's tag). */
  hint?: string;
  /** The group the row is listed under ("Books"), after the ungrouped rows. */
  group?: string;
}

export interface FilterField {
  /** The segment's name and the list's heading: "Rarity". */
  label: string;
  value: string;
  /** The first row, which clears the filter (value ''): "All rarities". */
  allLabel: string;
  choices: FilterChoice[];
  onChange: (value: string) => void;
}

// A ghost select's box (ui/Select): 44 px, words and a 20 px chevron 6 px apart; a minimum, never cut.
const SEGMENT =
  `relative grid ${FILTER_SEGMENT} grid-cols-[auto_1.25rem] items-center gap-x-1.5 rounded-[10px] py-1 pl-3 pr-2 text-left transition-colors ` +
  'hover:bg-ink/[.06] aria-expanded:bg-ink/[.06] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand';
export default function FilterBar({ fields }: { fields: FilterField[] }) {
  const base = useId();
  const [open, setOpen] = useState<number | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const segments = useRef<Array<HTMLButtonElement | null>>([]);
  const list = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);

  // A press outside the bar and its menu closes the menu.
  useEffect(() => {
    if (open === null) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!wrap.current?.contains(t) && !list.current?.contains(t)) setOpen(null);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  // The row the keys are on has the focus; the menu scrolls it into sight with its padding kept.
  useEffect(() => {
    if (open !== null) document.getElementById(`${base}-list-${active}`)?.focus({ preventScroll: true });
  }, [open, active, base]);

  const openAt = (n: number | null) => {
    if (n !== null) {
      const f = fields[n];
      setActive(Math.max(0, f.value === '' ? 0 : f.choices.findIndex((c) => c.value === f.value) + 1));
    }
    setOpen(n);
  };

  const close = (refocus: boolean) => {
    const was = open;
    setOpen(null);
    if (refocus && was !== null) segments.current[was]?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); close(true); return; }
    if (e.key === 'Tab') { setOpen(null); return; }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(active); return; }
    const last = rows.length - 1;
    const to = e.key === 'ArrowDown' ? Math.min(active + 1, last) : e.key === 'ArrowUp' ? Math.max(active - 1, 0) : e.key === 'Home' ? 0 : e.key === 'End' ? last : -1;
    if (to < 0) return;
    e.preventDefault();
    setActive(to);
  };

  const field = open === null ? null : fields[open];
  const rows = field ? [{ value: '', label: field.allLabel } as FilterChoice, ...field.choices] : [];
  const choose = (i: number) => { if (field && rows[i]) { field.onChange(rows[i].value); close(true); } };

  return (
    <div className={FILTER_ROW_PAD}>
      <div ref={wrap} className="relative">
        {/* The Library's filter row (index.css .library-filters): equal columns, first flush left, middle centred, last's chevron on the edge. */}
        <div role="group" aria-label="Filters" className={FILTER_ROW}>
          {fields.map((f, n) => {
            const on = f.value !== '';
            const chosen = f.choices.find((c) => c.value === f.value);
            const shown = on ? (chosen?.short ?? chosen?.label ?? f.value) : 'All';
            const isOpen = open === n;
            return (
              <button
                key={f.label}
                ref={(el) => { segments.current[n] = el; }}
                type="button"
                title={`${f.label}: ${shown}`}
                aria-haspopup="listbox"
                aria-expanded={isOpen}
                aria-controls={isOpen ? `${base}-list` : undefined}
                onClick={() => openAt(isOpen ? null : n)}
                className={SEGMENT}
              >
                <span className={cn('whitespace-nowrap', on ? FILTER_SET : 'text-ink', CAP)}>{on ? <><span className="sr-only">{f.label}: </span>{shown}</> : f.label}</span>
                <ChevronDown aria-hidden="true" className="size-5 text-ink-muted" />
              </button>
            );
          })}
        </div>

        {field && (
          <MenuPanel
            ref={list}
            id={`${base}-list`}
            // As wide as the bar's text edges, under it (mock filters, legend 8).
            anchor={wrap}
            aria-label={field.label}
            focusRows
            items={rows.map((c) => ({ label: c.label, selected: c.value === field.value, color: c.color, muted: c.value === '', hint: c.hint, group: c.group }))}
            active={active}
            onActive={setActive}
            onChoose={choose}
            onKeyDown={onKeyDown}
          />
        )}
      </div>
    </div>
  );
}
