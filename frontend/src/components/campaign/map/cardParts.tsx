// ============================================
// The parts of the cards the map's rail opens (Grid, GM tools, Draw, Spirit
// Layer, Measure, Spell area), written once so the cards keep one grid:
// 336 px wide, padding 16, gap 8, every control the inner width in equal
// columns, a 12 px caption above each control, binaries as two segments.
//
// A card stands beside the rail, bottom- or top-aligned with its cell and
// moved to stay inside the map (BesideRail); on a phone the same body is a
// strip across the map's foot (RailCard with `strip`).
// ============================================

import { useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { Pipette, User, X, type LucideIcon } from 'lucide-react';
import { SEGMENT_OFF, SEGMENT_ON, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';
import { OnOff, RowLabel } from '@/components/ui/SettingsBlocks';
import { cn } from '@/utils/cn';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { Select } from '@/components/ui/Input';
import { BlockHeader } from '@/components/ui/Block';

/** A caption above its control: 12 px sentence case, muted; a value may sit at its right. */
export function Caption({ children, value, slider = false, id }: { children: ReactNode; value?: ReactNode; slider?: boolean; id?: string }) {
  return (
    <div id={id} className={cn('flex items-baseline justify-between gap-2 text-xs leading-4 font-medium text-ink-muted', slider ? '-mb-2' : '-mb-1')}>
      <span>{children}</span>
      {value !== undefined && <b className="font-semibold text-ink-secondary tabular-nums">{value}</b>}
    </div>
  );
}

/**
 * Whom a group of settings reaches: "Only on your screen", "For everyone on this scene". The sub-header
 * (ui/Block BlockHeader tone="sub", 16/600 accent), 12 px of ink to its first row, 24 from the hairline that starts its group.
 */
export function GroupHeading({ children }: { children: ReactNode }) {
  // After a Sep: 24 px from the line to the capitals, so a new group reads larger than the air between two rows (Robin 14.12.).
  return <div data-group-head="" className="my-1 [[data-sep]+&]:mt-3"><BlockHeader tone="sub" as="div">{children}</BlockHeader></div>;
}

/** Help under the control it explains: 13 px, muted, left. */
export function Help({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn('m-0 text-[0.8125rem] leading-[1.125rem] text-ink-muted', className)}>{children}</p>;
}

/**
 * A line between groups: 12 px above and below it in the card's 8 px gap (the next group's header 24 px from the last one's ink).
 * Under a switch row, whose 52 px keeps about 10 px of air under its grey line, the line comes up into that air: 12 of ink.
 */
export function Sep({ wide = false }: { wide?: boolean }) {
  return <div aria-hidden="true" data-sep className={cn('my-[3.5px] h-px shrink-0 bg-ink/10 [[data-binary]+&]:-mt-[1.5px]', wide && '-mx-4')} />;
}

export interface SegOption<T> {
  value: T;
  label: string;
  icon?: LucideIcon;
  /** A longer name, as the tooltip (Draw's "Laser pointer"). */
  title?: string;
}

interface SegProps<T> {
  /** The caption, and the group's name. */
  label: string;
  /** Hidden captions name the group alone (a spirit token's row is captioned by its name). */
  caption?: ReactNode;
  options: SegOption<T>[];
  value: T | null;
  onChange: (value: T | null) => void;
  /** Columns; options.length by default. */
  columns?: number;
  /** Icon over a 12 px label (Draw's tools). */
  tools?: boolean;
  /**
   * The Spell area card's sizes (round 7), at any pointer, 16 px words: `field` 44 px segments (a 48 px track),
   * `beside` 40 px segments in a 44 px track, one line with a 44 px number field beside it.
   */
  size?: 'field' | 'beside';
  /** A press on the chosen segment clears the choice (Fog's Reveal | Hide). */
  deselect?: boolean;
  disabled?: boolean;
  /** Tour anchor on the group. */
  tour?: string;
}

/**
 * Segments in equal columns, one chosen: a radio group, the arrow keys
 * moving the choice as a radio group's do.
 */
export function Seg<T extends string | number | boolean>({ label, caption, options, value, onChange, columns, tools = false, size, deselect = false, disabled = false, tour }: SegProps<T>) {
  const group = useRef<HTMLDivElement>(null);
  const chosen = options.findIndex((o) => o.value === value);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (step === 0 || disabled) return;
    e.preventDefault();
    const next = (Math.max(chosen, 0) + step + options.length) % options.length;
    onChange(options[next].value);
    (group.current?.children[next] as HTMLElement | undefined)?.focus();
  };
  return (
    <>
      {caption !== null && <Caption>{caption ?? label}</Caption>}
      <div
        ref={group}
        role="radiogroup"
        aria-label={label}
        aria-disabled={disabled || undefined}
        data-tour={tour}
        onKeyDown={onKeyDown}
        className={cn('grid shrink-0', SEGMENT_TRACK)}
        style={{ gridTemplateColumns: `repeat(${columns ?? options.length}, minmax(0, 1fr))` }}
      >
        {options.map((o, i) => {
          const on = i === chosen;
          const Icon = o.icon;
          return (
            <button
              key={String(o.value)}
              type="button"
              role="radio"
              aria-checked={on}
              title={o.title}
              aria-label={o.title}
              disabled={disabled}
              tabIndex={on || (chosen < 0 && i === 0) ? 0 : -1}
              onClick={() => onChange(on && deselect ? null : o.value)}
              className={cn(
                'flex min-w-0 items-center justify-center rounded-lg px-2 whitespace-nowrap transition-colors select-none',
                'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:opacity-50 disabled:cursor-not-allowed',
                tools ? 'h-12 pointer-coarse:h-13 flex-col gap-1 text-xs leading-4' : size ? cn(size === 'field' ? 'h-11' : 'h-10', 'gap-2 text-base') : 'h-9 pointer-coarse:h-11 gap-2 text-sm pointer-coarse:text-[1rem]',
                // The chosen segment as ChoiceSegments (ui/ChoiceSegments.tsx) shows it: filled, style B.
                on ? SEGMENT_ON : SEGMENT_OFF,
              )}
            >
              {Icon && <Icon className="size-4 shrink-0" aria-hidden="true" />}
              <span className={size ? 'whitespace-nowrap [text-box:trim-both_cap_alphabetic]' : 'truncate'}>{o.label}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}

/**
 * A yes/no setting: a settings row (Robin 14.12., the terrain mock's "Paint difficult terrain"): its title (16 ink) with a one-line grey
 * description 10 px of ink under it, the shared switch at the right centred on the two lines, 52 px high. A hairline above every row
 * but the first of a group (under a sub-header, after a Sep, or first in the card); the card's 8 px gap is given back over the line,
 * so the line has the rows' own air on both sides. Under a sub-header the row comes up 8.5 px: 12 px of ink from the header.
 * Two named choices that are not on and off (Everyone | Only me) pass choices and stay two segments.
 */
export function Binary({ label, caption, hint, value, onChange, off = 'Off', on = 'On', choices = false, disabled, tour }: {
  label: string; caption?: ReactNode;
  /** The grey line under the title: what the switch does, in one short line. Every switch row has one. */
  hint?: ReactNode;
  value: boolean; onChange: (on: boolean) => void; off?: string; on?: string; choices?: boolean; disabled?: boolean; tour?: string;
}) {
  if (!choices) return (
    <div data-binary="" data-tour={tour} className={cn(
      '-mt-2 flex min-h-13 items-center justify-between gap-3 border-t border-ink/10 py-1 text-base leading-5 text-ink',
      'first:mt-0 first:border-t-0 [[data-sep]+&]:mt-0 [[data-sep]+&]:border-t-0 [[data-group-head]+&]:-mt-[8.5px] [[data-group-head]+&]:border-t-0',
    )}>
      {caption !== null && <RowLabel label={caption ?? label} hint={hint} />}
      <OnOff label={label} checked={value} disabled={disabled} onChange={onChange} />
    </div>
  );
  return (
    <Seg<boolean>
      label={label}
      caption={caption}
      options={[{ value: false, label: off }, { value: true, label: on }]}
      value={value}
      onChange={(v) => { if (v !== null) onChange(v); }}
      disabled={disabled}
      tour={tour}
    />
  );
}

/** A slider with its caption and value above; the 44 px hit area starts under the caption. */
export function Slider({ label, valueText, min, max, step, value, onChange, onCommit }: {
  label: string; valueText: string; min: number; max: number; step: number; value: number;
  onChange: (value: number) => void;
  /** Told when a drag or a key ends, for a save that should not follow every step. */
  onCommit?: () => void;
}) {
  return (
    <>
      <Caption slider value={valueText}>{label}</Caption>
      <input
        type="range"
        aria-label={label}
        aria-valuetext={valueText}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={onCommit}
        onKeyUp={onCommit}
        className="card-slider h-10 pointer-coarse:h-11 w-full shrink-0 cursor-pointer"
        style={{ '--fill': `${((value - min) / (max - min)) * 100}%` } as CSSProperties}
      />
    </>
  );
}

/**
 * A full-width (or grid-cell) button: an action on the whole scene, or Undo / Redo. Style B's soft button (ui/Button soft, Robin 13.12.):
 * filled, no border, radius 10, 44 px whatever the pointer, semibold; 14 px words with a mouse so three fit a 336 px card, 16 on touch.
 * Pressed: the same fill, the words in the accent (r5 G3). Mistwarden, 2026-12-14 (Blocks-2 B21).
 */
export function CardButton({ children, onClick, disabled, danger, icon: Icon, title, label, pressed, onBlur }: {
  children: ReactNode; onClick: () => void; disabled?: boolean; danger?: boolean; icon?: LucideIcon; title?: string; label?: string; pressed?: boolean; onBlur?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      onBlur={onBlur}
      disabled={disabled}
      title={title}
      aria-label={label}
      aria-pressed={pressed}
      className={cn(
        'inline-flex h-11 min-w-0 shrink-0 items-center justify-center gap-2 rounded-[10px] bg-fill px-3 text-sm pointer-coarse:text-base font-semibold whitespace-nowrap transition-colors hover:bg-fill-on',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50 disabled:cursor-not-allowed',
        danger ? 'text-danger-ink' : pressed ? 'text-brand-ink' : 'text-ink',
      )}
    >
      {Icon && <Icon className="size-4 shrink-0" aria-hidden="true" />}
      <span className="truncate">{children}</span>
    </button>
  );
}

/** Buttons side by side in equal columns. */
export function ButtonRow({ children }: { children: ReactNode }) {
  return <div className="grid shrink-0 auto-cols-fr grid-flow-col gap-2">{children}</div>;
}

/** The app's select, full width under its caption. */
export function CardSelect({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  return (
    <>
      <Caption>{label}</Caption>
      <Select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="shrink-0 text-sm pointer-coarse:text-base">
        {children}
      </Select>
    </>
  );
}

export interface Swatch {
  name: string;
  value: string;
  /** The user's player colour: drawn with a person glyph. */
  me?: boolean;
}

const HEX = /^#?([0-9a-f]{6})$/i;
/** A typed colour as #rrggbb, or null while it is not one yet. */
export const parseHex = (typed: string): string | null => {
  const m = HEX.exec(typed.trim());
  return m ? `#${m[1].toLowerCase()}` : null;
};

/**
 * One colour grid (Walls, Lights, Draw): 6 columns of 44 px cells, the
 * swatches, then the pipette (the system's colour picker) and the hex field
 * over the rest of the last row, at least two cells. With `hex` off, the
 * pipette alone ends the row (the grid popover's line colour).
 */
export function ColourGrid({ label, swatches, value, onChange, valueName, hex = true, custom = true, columns = 6 }: {
  label: string; swatches: Swatch[]; value: string; onChange: (colour: string) => void;
  /** The chosen colour's name at the caption's right. */
  valueName?: string;
  hex?: boolean;
  /** The pipette, for any colour; off where only the swatches may be had (the ruler). */
  custom?: boolean;
  columns?: number;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const lower = value.toLowerCase();
  const named = swatches.some((s) => s.value.toLowerCase() === lower);
  const used = (swatches.length % columns) + 1;
  const span = Math.max(2, columns - used);
  return (
    <>
      <Caption value={valueName}>{label}</Caption>
      <div role="radiogroup" aria-label={label} className="grid shrink-0 justify-items-center gap-1" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {swatches.map((s) => {
          const on = s.value.toLowerCase() === lower;
          return (
            <button
              key={s.value + s.name}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={s.name}
              title={s.name}
              onClick={() => { setDraft(null); onChange(s.value.toLowerCase()); }}
              className="flex size-10 pointer-coarse:size-11 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-brand"
            >
              <i
                className={cn('flex size-6 items-center justify-center rounded-full border border-ink/30 not-italic', on && 'shadow-[0_0_0_2px_var(--color-surface),0_0_0_4px_var(--color-brand)]')}
                style={{ background: s.value }}
              >
                {s.me && <User className="size-3.5 text-canvas" strokeWidth={2.5} aria-hidden="true" />}
              </i>
            </button>
          );
        })}
        {custom && <label
          title="Pick a custom colour"
          className={cn(
            'relative flex size-10 pointer-coarse:size-11 cursor-pointer items-center justify-center rounded-xl border text-ink has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand',
            !named ? 'border-brand bg-brand/15 text-brand-ink' : 'border-ink/15 bg-ink/5 hover:bg-ink/10',
          )}
        >
          <Pipette className="size-4" aria-hidden="true" />
          <input
            type="color"
            aria-label="Pick a custom colour"
            value={/^#[0-9a-f]{6}$/.test(lower) ? lower : '#000000'}
            onChange={(e) => { setDraft(null); onChange(e.target.value.toLowerCase()); }}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
          />
        </label>}
        {custom && hex && (
          <input
            type="text"
            aria-label="Custom colour hex code"
            value={draft ?? lower}
            maxLength={7}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => {
              setDraft(e.target.value);
              const colour = parseHex(e.target.value);
              if (colour) onChange(colour);
            }}
            onBlur={() => setDraft(null)}
            className="input-field h-10 pointer-coarse:h-11 w-full min-w-0 justify-self-stretch font-mono text-sm pointer-coarse:text-base"
            style={{ gridColumn: `span ${span}` }}
          />
        )}
      </div>
    </>
  );
}

/**
 * Where a card or popover beside the rail goes: left of the rail (8 px),
 * aligned with its cell's bottom (`bottom`) or top, moved to stay inside the
 * map shown (the nearest [data-rail-area]), 8 px in from its edges. Placed
 * inside the cell's own box (RailCell), so a press on the cell stays inside.
 */
function useBesideRail(align: 'top' | 'bottom') {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ style: CSSProperties; before: number; after: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    const cell = el?.parentElement;
    const rail = el?.closest('nav');
    const area = el?.closest<HTMLElement>('[data-rail-area]');
    if (!el || !cell || !rail || !area) return;
    const place = () => {
      const c = cell.getBoundingClientRect();
      const r = rail.getBoundingClientRect();
      const a = area.getBoundingClientRect();
      const height = Math.max(0, a.height - 16);
      const top = a.top + 8 - c.top;
      setBox({
        style: { top, right: c.right - r.left + 8, height },
        // The room before and after the card along the column, which gives way first when the card is taller.
        before: align === 'top' ? Math.max(0, c.top - a.top - 8) : 0,
        after: align === 'bottom' ? Math.max(0, a.bottom - 8 - c.bottom) : 0,
      });
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(area);
    watch.observe(rail);
    return () => watch.disconnect();
  }, [align]);
  return { ref, box };
}

/** A column beside the rail that holds a card or popover where useBesideRail says. */
export function BesideRail({ align = 'bottom', children }: { align?: 'top' | 'bottom'; children: ReactNode }) {
  const { ref, box } = useBesideRail(align);
  return (
    <div
      ref={ref}
      className="pointer-events-none absolute z-40 flex flex-col"
      // Unplaced for the one frame before it is measured.
      style={box ? box.style : { visibility: 'hidden', top: 0, right: 0 }}
    >
      <div className="min-h-0" style={{ flex: align === 'top' ? `0 1 ${box?.before ?? 0}px` : '1 1 0' }} />
      <div className="pointer-events-auto flex max-h-full min-h-0 shrink-0 flex-col">{children}</div>
      <div className="min-h-0" style={{ flex: align === 'bottom' ? `0 1 ${box?.after ?? 0}px` : '1 1 0' }} />
    </div>
  );
}

export interface RailCardProps {
  title: string;
  /** The region's name, where it is not the title ("Drawing tools"). */
  label?: string;
  /** Before the title (Spirit Layer's ghost). */
  icon?: LucideIcon;
  onClose: () => void;
  /** The close button's name. */
  closeLabel?: string;
  /** Under the header, fixed with it (GM tools' tabs). */
  tabs?: ReactNode;
  children: ReactNode;
  /** A phone's strip across the map's foot, rather than a card beside the rail. */
  strip?: boolean;
}

/**
 * A tool's card: the header (and tabs) fixed, the rest scrolling under them
 * with a fade where there is more. As a strip on a phone it is at most half
 * the map's height (the dock is its size container).
 */
export function RailCard({ title, label = title, icon: Icon, onClose, closeLabel = 'Close', tabs, children, strip = false }: RailCardProps) {
  const { ref: bodyCue, more } = useScrollMore<HTMLDivElement>();
  return (
    <section
      aria-label={label}
      className={cn(
        'pointer-events-auto flex min-h-0 flex-col text-ink',
        strip
          ? 'max-h-[50cqh] short:max-h-[45cqh] w-full border-t border-brand/20 bg-surface-light shadow-[0_-10px_30px_var(--color-canvas)] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]'
          : 'max-h-full w-[21rem] max-w-[calc(100vw-2rem)] rounded-xl border border-brand/20 bg-surface/95 px-4 shadow-[0_10px_25px_var(--color-canvas)] backdrop-blur-xs',
      )}
    >
      <div className={cn('flex shrink-0 flex-col', strip ? 'pt-1' : 'pt-1')}>
        {/* The X's 20-px icon, centred in its 40-px box (44 on a touch screen), ends on the content edge, 16 px in like the title. */}
        <div className="-mr-2.5 pointer-coarse:-mr-3 flex items-center gap-u8">
          {Icon && <Icon className="size-5 shrink-0 text-spirit-ink" aria-hidden="true" />}
          <h3 className="m-0 min-w-0 flex-1 truncate font-heading text-lg leading-6 font-bold text-brand-ink">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={closeLabel}
            title={closeLabel}
            className="inline-flex size-10 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-[10px] text-ink-muted hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
        {tabs}
      </div>
      {/* Its scroll padding brings a focused control in with its ring, not cut off at the edge. */}
      <div ref={bodyCue} data-card-body="" className={cn('-mx-u16 flex min-h-0 flex-col gap-u8 overflow-y-auto overscroll-contain scroll-py-u8 px-u16 pt-u8 pb-u16', scrollFade(more))}>
        {children}
      </div>
    </section>
  );
}

/**
 * A card's tabs (GM tools' Fog · Walls · Lights · Terrain): underlined, so they do not read as a mode switch. 16 px as
 * every control in the cards; the line under them ends on the content edge, as the rows' hairlines (terrain mock 4).
 * A tab's count is for screen readers only: four names fit one line at 360 without it.
 */
export function CardTabs<T extends string>({ label, tabs, value, onChange }: { label: string; tabs: { value: T; label: string; count?: number; tour?: string }[]; value: T; onChange: (value: T) => void }) {
  return (
    <div role="tablist" aria-label={label} className="grid auto-cols-fr grid-flow-col border-b border-ink/10">
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={t.value === value}
          aria-label={t.count ? `${t.label} (${t.count})` : undefined}
          data-tour={t.tour}
          onClick={() => onChange(t.value)}
          className={cn(
            'flex h-11 items-center justify-center px-1 text-base whitespace-nowrap focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand',
            t.value === value ? 'font-semibold text-brand-ink shadow-[inset_0_-3px_0_var(--color-brand)]' : 'font-medium text-ink-muted hover:text-ink',
          )}
        >
          <span className="[text-box:trim-both_cap_alphabetic]">{t.label}</span>
        </button>
      ))}
    </div>
  );
}
