// Added for Mistwarden on 2026-12-13.
// ============================================
// FilterBar: a Library tab's filters as one bar of equal segments
//
// As the approved mockup draws it: one rounded bar, the segments equal and
// filling the width. A segment has a small grey label line (the name, a
// chevron 8 px from the right edge) and under it the value, 16 px, over the
// segment's whole width, so "Very rare" or "Legendary" is never cut or
// wrapped (14 px when the bar is 320 px or narrower). A choice with a long name (an import's title) shows its short word (the tag) here, the full name in the list and the title; a tag too long for the segment wraps, never cut. A filter that is set
// has the brand border and tint, so it never looks like an unset one.
//
// A segment opens the app's one menu (MenuPanel, as a Select's): one row per
// choice, a dot where the choice has a colour, a check at the right on the
// chosen one. One choice; the first row ("All rarities", value '') clears the
// filter. Escape, a click outside or Tab closes it; the arrows, Home and End
// move along the rows.
// ============================================

import { useEffect, useId, useRef, useState } from 'react';
import { ChevronsUpDown } from 'lucide-react';
import { CAP } from '@/components/ui/SettingsBlocks';
import { MenuPanel } from '@/components/ui/MenuPanel';
import { cn } from '@/utils/cn';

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

// A minimum, so a wrapped tag makes the bar taller; important, as the touch rule for buttons in index.css is unlayered.
const SEGMENT =
  'relative grid min-h-[3.25rem]! min-w-0 grid-cols-[minmax(0,1fr)_0.875rem] content-center items-center gap-x-1 gap-y-2 rounded-lg px-2 pb-0.5 text-left ' +
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand';
export default function FilterBar({ fields }: { fields: FilterField[] }) {
  const base = useId();
  const [open, setOpen] = useState<number | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const segments = useRef<Array<HTMLButtonElement | null>>([]);
  const list = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const anchor = useRef<HTMLElement | null>(null);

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
      anchor.current = segments.current[n];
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
    <div className="px-4 pt-3 pb-2.5">
      <div ref={wrap} className="@container relative">
        <div role="group" aria-label="Filters" className="grid grid-cols-3 rounded-xl border border-ink/12 bg-canvas p-1">
          {fields.map((f, n) => {
            const on = f.value !== '';
            const chosen = f.choices.find((c) => c.value === f.value);
            const shown = on ? (chosen?.short ?? chosen?.label ?? f.value) : 'All';
            const isOpen = open === n;
            // The hairline in front of a segment is left out beside a set or open one, whose border is its own edge.
            const edge = (m: number) => fields[m]?.value !== '' || open === m;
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
                className={cn(
                  SEGMENT,
                  n > 0 && !edge(n) && !edge(n - 1) && "before:absolute before:-left-px before:top-3 before:h-7 before:w-px before:bg-ink/12 before:content-['']",
                  on && 'bg-brand/15 shadow-[inset_0_0_0_1px_var(--color-brand)]',
                  isOpen && 'bg-brand/25 shadow-[inset_0_0_0_1px_var(--color-brand-ink)]',
                )}
              >
                <span className={cn('col-start-1 whitespace-nowrap text-[13px] text-ink-muted', CAP)}>{f.label}</span>
                <ChevronsUpDown aria-hidden="true" className={cn('col-start-2 row-start-1 size-3.5', on || isOpen ? 'text-brand-ink' : 'text-ink-muted')} />
                <span className={cn('col-span-2 row-start-2 -mb-1 min-w-0 pb-1 [overflow-wrap:anywhere] text-base text-ink @max-[320px]:text-sm', on && 'font-semibold', CAP)}>{shown}</span>
              </button>
            );
          })}
        </div>

        {field && (
          <MenuPanel
            ref={list}
            id={`${base}-list`}
            anchor={anchor}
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
