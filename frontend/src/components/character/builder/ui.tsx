// Added for Mistwarden on 2026-12-06.
/**
 * The character builder's small parts, sized as the approved boards are:
 * 44-px targets, radii 10 (controls) and 14 (cards), 2-px borders on sibling
 * cards with the selection shown by colour, origins by colour (background
 * pink, class blue, species green, extra amber, pickable dashed blue).
 */

import { Minus, Plus, X, type LucideIcon } from 'lucide-react';
import { cn } from '@/utils/cn';
import type { Origin } from '@/utils/characterBuilder';
import { CARD_TITLE_CLASS } from '@/components/ui/PanelHeader';

/** A control's frame. */
export const CONTROL = 'rounded-[10px] border border-ink/12 focus-visible:outline-2 focus-visible:outline-brand';
/** A card: the panels beside and below the lists. */
export const CARD = 'rounded-[14px] border border-hairline bg-surface';
export const SECTION = 'border-t-2 border-brand/50 pt-2';
export const SECTION_LABEL = 'text-xs font-bold tracking-[.04em] text-brand-ink uppercase';
/** A card's title with its rule below, as the Abilities and Skills boards draw it. */
export const CARD_TITLE = cn(CARD_TITLE_CLASS, 'border-b-2 border-brand/50 pb-4 [text-box:trim-both_cap_alphabetic]');
export const MUTED = 'text-ink-muted';

/** Two parts of one line, set apart by a short vertical hairline as tall as the capitals; a screen reader hears a comma. */
export const Sep = () => (<><span className="sr-only">, </span><span aria-hidden="true" className="mx-2 inline-block h-[1cap] w-px bg-hairline" /></>);

export const ORIGIN_DOT: Record<Origin, string> = {
  background: 'bg-damage-ink',
  class: 'bg-info-ink',
  species: 'bg-success-ink',
  extra: 'bg-warning-ink',
};
/** A pill or toggle of that origin: its border and tint. */
export const ORIGIN_TINT: Record<Origin, string> = {
  background: 'border-damage-ink/60 bg-damage-ink/13',
  class: 'border-info-ink/60 bg-info-ink/13',
  species: 'border-success-ink/60 bg-success-ink/13',
  extra: 'border-warning-ink/60 bg-warning-ink/13',
};
export const PICKABLE = 'border-dashed border-info-ink/70';

/** A status pill: the header's 26 px, a list's 30–32. */
export function Pill({ children, className, dashed }: { children: React.ReactNode; className?: string; dashed?: boolean }) {
  return (
    <span className={cn('inline-flex h-[26px] shrink-0 items-center whitespace-nowrap rounded-full border px-3 text-[13px]',
      dashed ? 'border-dashed border-ink/25 text-ink-muted' : 'border-ink/18 text-ink', className)}>
      {children}
    </span>
  );
}

export function Dot({ origin, className }: { origin: Origin | 'pickable' | 'none'; className?: string }) {
  return (
    <span aria-hidden="true" className={cn('size-2.5 shrink-0 rounded-full',
      origin === 'pickable' ? 'border-2 border-dashed border-info-ink' : origin === 'none' ? 'border border-ink-muted/50' : ORIGIN_DOT[origin], className)} />
  );
}

/** A dot list: the dot in its own column, wrapped text never under it. */
export function DotList({ items }: { items: Array<{ key: string; origin: Origin; children: React.ReactNode }> }) {
  return (
    <ul className="grid grid-cols-[10px_minmax(0,1fr)] items-start gap-x-2.5 gap-y-1.5 text-[0.875rem] leading-[1.45] text-ink-muted">
      {items.map((item) => (
        <li key={item.key} className="contents">
          <Dot origin={item.origin} className="mt-[5px]" />
          <span className="min-w-0">{item.children}</span>
        </li>
      ))}
    </ul>
  );
}

/** − big number +, its label centred above, the 52-px round buttons of the boards. */
export function BigStepper({ label, value, min, max, onChange, note }: {
  label: string; value: number; min: number; max: number; onChange: (n: number) => void; note?: string;
}) {
  const button = 'grid size-[52px] shrink-0 place-items-center rounded-full border border-ink/18 bg-surface-light text-ink hover:bg-ink/10 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-brand';
  return (
    <div className="flex flex-col gap-2.5">
      <div className={cn(SECTION_LABEL, 'text-center')}>{label}</div>
      <div className="grid grid-cols-[52px_minmax(0,1fr)_52px] items-center gap-2">
        <button type="button" className={button} aria-label={`Lower ${label.toLowerCase()}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - 1))}>
          <Minus className="size-5" aria-hidden="true" />
        </button>
        <div className="text-center">
          <div className="font-heading text-[40px] font-bold leading-none text-ink" aria-live="polite">{value}</div>
          {note && <div className="mt-0.5 whitespace-nowrap text-xs text-ink-muted">{note}</div>}
        </div>
        <button type="button" className={button} aria-label={`Raise ${label.toLowerCase()}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + 1))}>
          <Plus className="size-5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

/** A segmented control: equal segments, flush, the chosen one in the brand colour. */
export function Segmented<T extends string>({ label, options, value, onChange, className }: {
  label: string; options: Array<{ value: T; label: string }>; value: T; onChange: (v: T) => void; className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn('grid gap-1 rounded-xl border border-ink/12 bg-surface p-1', className)} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={o.value === value}
          onClick={() => onChange(o.value)}
          className={cn('h-10 whitespace-nowrap rounded-[10px] px-2 text-sm focus-visible:outline-2 focus-visible:outline-brand',
            o.value === value ? 'bg-brand font-bold text-brand-text' : 'text-ink-muted hover:bg-ink/5')}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A label's decorative symbol: 14 px, muted (as the level-up wizard's). */
export const LABEL_ICON = 'size-3.5 shrink-0 text-ink-muted';

/** A tile of the aside's row of three: label (with its symbol) above, a 14-px value. */
export function Tile({ label, icon: Icon, value }: { label: string; icon?: LucideIcon; value: React.ReactNode }) {
  return (
    <div className="min-w-0 rounded-[10px] bg-canvas p-2 text-center">
      <div className="flex items-center justify-center gap-1 whitespace-nowrap text-[11px] leading-4 text-ink-muted">{Icon && <Icon className={LABEL_ICON} aria-hidden="true" />}{label}</div>
      <div className="mt-0.5 truncate text-sm font-bold text-ink">{value}</div>
    </div>
  );
}

/** The dashed "add" button of the boards' Extras cards. */
export function AddButton({ children, onClick, className }: { children: React.ReactNode; onClick: () => void; className?: string }) {
  return (
    <button type="button" onClick={onClick}
      className={cn('flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-[10px] border border-dashed border-ink/30 px-3 text-sm text-ink-muted hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand', className)}>
      <Plus className="size-4" aria-hidden="true" />{children}
    </button>
  );
}

export function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} onClick={onClick}
      className="grid size-11 shrink-0 place-items-center rounded-[10px] border border-ink/12 text-ink hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand">
      <X className="size-[18px]" aria-hidden="true" />
    </button>
  );
}
