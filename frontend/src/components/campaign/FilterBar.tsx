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
// A segment opens a list as wide as the bar: a heading (the filter's name,
// "Pick one"), then one 44 px row per choice, a dot where the choice has a
// colour, a check at the right on the chosen one. One choice; the first row
// ("All rarities", value '') clears the filter. Escape, a click outside or
// Tab closes it; the arrows, Home and End move along the rows.
// ============================================

import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronsUpDown } from 'lucide-react';
import { CAP, EX } from '@/components/ui/SettingsBlocks';
import { cn } from '@/utils/cn';

export interface FilterChoice {
  value: string;
  label: string;
  /** The word the closed segment shows, where the list's is longer ("Changed" for "Changed here"). */
  short?: string;
  /** A colour for the row's dot (a rarity's). */
  color?: string;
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
const ROW =
  'relative grid min-h-11 w-full items-center gap-x-3 border-t py-1 border-ink/12 px-3 text-left text-base text-ink ' +
  'hover:bg-brand/10 focus-visible:bg-brand/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand';

export default function FilterBar({ fields }: { fields: FilterField[] }) {
  const base = useId();
  const [open, setOpen] = useState<number | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const segments = useRef<Array<HTMLButtonElement | null>>([]);
  const list = useRef<HTMLDivElement>(null);

  // A press outside the bar and its list closes the list.
  useEffect(() => {
    if (open === null) return;
    const away = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(null); };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  // The chosen row (else the first) takes the focus when a list opens; focusing scrolls it into sight on a short sheet.
  useEffect(() => {
    if (open === null) return;
    const rows = list.current?.querySelectorAll<HTMLElement>('[role=option]');
    (list.current?.querySelector<HTMLElement>('[aria-selected=true]') ?? rows?.[0])?.focus();
  }, [open]);

  const close = (refocus: boolean) => {
    const was = open;
    setOpen(null);
    if (refocus && was !== null) segments.current[was]?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); close(true); return; }
    if (e.key === 'Tab') { setOpen(null); return; }
    const rows = [...(list.current?.querySelectorAll<HTMLElement>('[role=option]') ?? [])];
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const to = e.key === 'ArrowDown' ? Math.min(at + 1, rows.length - 1) : e.key === 'ArrowUp' ? Math.max(at - 1, 0) : e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    rows[to]?.focus();
  };

  const field = open === null ? null : fields[open];
  const rows = field ? [{ value: '', label: field.allLabel } as FilterChoice, ...field.choices] : [];
  const dots = rows.some((c) => c.color);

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
                onClick={() => setOpen(isOpen ? null : n)}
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
          <div
            ref={list}
            id={`${base}-list`}
            role="listbox"
            aria-label={field.label}
            onKeyDown={onKeyDown}
            className="absolute inset-x-0 top-[calc(100%+4px)] z-20 max-h-[min(24rem,60dvh)] overflow-y-auto rounded-lg border border-ink/12 bg-surface shadow-[0_20px_25px_-5px_rgb(0_0_0/.45),0_8px_10px_-6px_rgb(0_0_0/.45)]"
          >
            <div aria-hidden="true" className="flex h-[2.625rem] items-center justify-between px-3 text-xs uppercase tracking-[.1em] text-brand-ink">
              <span className={CAP}>{field.label}</span>
              <span className={cn('text-[13px] normal-case tracking-normal text-ink-muted', CAP)}>Pick one</span>
            </div>
            {rows.map((c) => {
              const chosen = c.value === field.value;
              return (
                <button
                  key={c.value}
                  type="button"
                  role="option"
                  aria-selected={chosen}
                  tabIndex={-1}
                  onClick={() => { field.onChange(c.value); close(true); }}
                  className={cn(ROW, dots ? 'grid-cols-[8px_minmax(0,1fr)_20px]' : 'grid-cols-[minmax(0,1fr)_20px]', chosen && 'bg-brand/15 font-semibold', c.value === '' && !chosen && 'text-ink-secondary')}
                >
                  {dots && <i aria-hidden="true" className="size-2 rounded-full" style={{ background: c.color ?? 'transparent' }} />}
                  <span className={cn('[overflow-wrap:anywhere]', EX)}>{c.label}</span>
                  {chosen && <Check aria-hidden="true" className="size-4 justify-self-end text-brand-ink" />}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
