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

import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import { Ellipsis, X, type LucideIcon } from 'lucide-react';
import { CLOSE_BUTTON } from '@/components/ui/Modal';
import TitleTile from '@/components/ui/TitleTile';
import { SEGMENT_LABEL, SEGMENT_OFF, SEGMENT_ON, SEGMENT_SIZE, SEGMENT_TRACK } from '@/components/ui/ChoiceSegments';
import { FieldLabel, OnOff } from '@/components/ui/SettingsBlocks';
import { Row } from '@/components/ui/Row';
import { cn } from '@/utils/cn';
import type { Box } from '@/utils/weather';
import { TABLE_CARD } from '@/constants/layout';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { Select } from '@/components/ui/Input';
import { BlockHeader, BlockRow } from '@/components/ui/Block';
import { CARD_TITLE_CLASS } from '@/components/ui/PanelHeader';
import { NO_COVER, useTableChrome } from '@/stores/tableChromeStore';
import InkIcon from '@/components/sheet-head/InkIcon';
import PressedTabs from '@/components/sheet-head/PressedTabs';
import ScenesMenu from '@/components/campaign/ScenesMenu';
import type { MenuItem } from '@/components/ui/menu';
import { justShown, pressIsEarly } from '@/components/character-sheets/fifth-edition/components/justShown';

/** A caption above its control: the shared field label (SettingsBlocks FieldLabel), 12 px of ink over the control (the card's gap); a value may sit at its right. */
export function Caption({ children, value, slider = false, id }: { children: ReactNode; value?: ReactNode; slider?: boolean; id?: string }) {
  return <FieldLabel as="div" id={id} value={value} slider={slider}>{children}</FieldLabel>;
}

/**
 * Whom a group of settings reaches: "Only on your screen", "For everyone on this scene". The group head
 * (ui/Block BlockHeader tone="sub"), 28 px of ink above it, 16 to its first row or control.
 */
export function GroupHeading({ children }: { children: ReactNode }) {
  return <BlockHeader tone="sub" as="div">{children}</BlockHeader>;
}

/** A line before a part without a group head (a destructive button, a mode row): 16 px of ink above and below (index.css ROWS, [data-card-body] > [data-sep]). */
export function Sep({ wide = false }: { wide?: boolean }) {
  return <div aria-hidden="true" data-sep className={cn('h-px shrink-0 bg-(--row-rule)', wide && '-mx-4')} />;
}

export interface SegOption<T> {
  value: T;
  label: string;
  icon?: LucideIcon;
  /** A longer name, as the tooltip (Draw's "Text label"). */
  title?: string;
  /** Columns the segment takes, where they are not all one wide. */
  span?: number;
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
  /** A grid of tools, an icon beside each word (Draw, the walls' tools). */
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
        data-box=""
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
              style={o.span ? { gridColumn: `span ${o.span}` } : undefined}
              aria-label={o.title}
              disabled={disabled}
              tabIndex={on || (chosen < 0 && i === 0) ? 0 : -1}
              onClick={() => onChange(on && deselect ? null : o.value)}
              className={cn(
                // The house segment (ui/ChoiceSegments): its sizes, its label, its chosen and plain look.
                'flex min-w-0 items-center justify-center rounded-lg px-2 whitespace-nowrap transition-colors select-none',
                'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand disabled:opacity-50 disabled:cursor-not-allowed',
                SEGMENT_SIZE[tools ? 'tools' : size ?? 'card'],
                on ? SEGMENT_ON : SEGMENT_OFF,
              )}
            >
              {Icon && (tools
                ? <InkIcon size={20} line={false}><Icon className="size-5" aria-hidden="true" /></InkIcon>
                : <Icon className="size-4 shrink-0" aria-hidden="true" />)}
              <span className={cn(SEGMENT_LABEL, !size && !tools && 'segment-label-clip')}>{o.label}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}

/**
 * A yes/no setting: the app's row (ui/Row) with its title, a one-line grey description and the shared switch at the right,
 * centred on the two lines. Its hairline and air are the row's (index.css ROWS). Two named choices that are not on and off
 * (Everyone | Only me) pass choices and stay two segments.
 */
export function Binary({ label, caption, hint, value, onChange, off = 'Off', on = 'On', choices = false, disabled, tour }: {
  label: string; caption?: ReactNode;
  /** The grey line under the title: what the switch does, in one short line. Every switch row has one. */
  hint?: ReactNode;
  value: boolean; onChange: (on: boolean) => void; off?: string; on?: string; choices?: boolean; disabled?: boolean; tour?: string;
}) {
  if (!choices) return (
    <Row data-binary="" data-tour={tour} title={caption ?? label} line={hint} trailing={<OnOff label={label} checked={value} disabled={disabled} onChange={onChange} />} />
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
export function CardButton({ children, onClick, disabled, danger, primary, icon: Icon, title, label, pressed, onBlur }: {
  children: ReactNode; onClick: () => void; disabled?: boolean; danger?: boolean; primary?: boolean; icon?: LucideIcon; title?: string; label?: string; pressed?: boolean; onBlur?: () => void;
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
        'inline-flex h-11 min-w-0 shrink-0 items-center justify-center gap-2 rounded-[10px] px-3 text-sm pointer-coarse:text-base font-semibold whitespace-nowrap transition-colors',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50 disabled:cursor-not-allowed',
        // A primary that cannot be pressed yet is no primary: the plain fill, muted words (the sketch).
        primary && !disabled ? 'bg-brand-ink text-on-brand hover:bg-brand-ink/90' : cn('bg-fill hover:bg-fill-on', primary ? 'text-ink-muted' : danger ? 'text-danger-ink' : pressed ? 'text-brand-ink' : 'text-ink'),
      )}
    >
      {Icon && <Icon className="size-4 shrink-0" aria-hidden="true" />}
      <span className="truncate">{children}</span>
    </button>
  );
}

/** Buttons side by side in equal columns, 16 px under what they close; `more` is the card's "..." at their end. */
export function ButtonRow({ children, more }: { children?: ReactNode; more?: ReactNode }) {
  return (
    <div data-buttons="" className="mt-u4 flex shrink-0 gap-u8 [[data-buttons]+&]:-mt-u4">
      <div className="grid min-w-0 flex-1 auto-cols-fr grid-flow-col gap-u8">{children}</div>
      {more}
    </div>
  );
}

export interface MoreAction {
  id: string;
  label: string;
  /** Asked twice: what the row says after its first press. */
  ask?: string;
  run: () => void;
}

/** The one thing seldom used, where the card has no other button: full width with its own words, in place of a lone "...". */
export function AskedButton({ label, ask, run }: Pick<MoreAction, 'label' | 'ask' | 'run'>) {
  const [asking, setAsking] = useState(false);
  return (
    <CardButton danger={asking} onBlur={() => setAsking(false)} onClick={() => {
      if (pressIsEarly()) return;
      justShown();
      if (asking || !ask) run(); else setAsking(true);
    }}>{asking ? ask : label}</CardButton>
  );
}

/** A card's "...": what is seldom used. A row with `ask` runs on its second press; closing the menu takes the question back. */
export function CardMore({ actions }: { actions: MoreAction[] }) {
  const [armed, setArmed] = useState<string | null>(null);
  if (actions.length === 0) return null;
  const items: MenuItem[] = actions.map(({ id, label, ask, run }) => {
    const asking = armed === id;
    return {
      kind: 'command',
      id,
      label: asking && ask ? ask : label,
      tone: asking ? 'danger' : undefined,
      keepsOpen: !!ask && !asking,
      run: () => {
        if (!ask) { run(); return; }
        // A double tap is one press (justShown.ts): it never confirms.
        if (pressIsEarly()) return;
        justShown();
        if (asking) run(); else setArmed(id);
      },
    };
  });
  return (
    <ScenesMenu
      label="More"
      title="More."
      items={items}
      asPanel
      onClose={() => setArmed(null)}
      buttonClassName="flex size-11 shrink-0 items-center justify-center rounded-[10px] bg-fill text-ink transition-colors hover:bg-fill-on focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
    >
      <Ellipsis className="size-5" aria-hidden="true" />
    </ScenesMenu>
  );
}

/** A closed ghost select at a settings row's end: it overhangs the row's padding, its chevron's ink ends on the content edge (index.css --chevron-ink-in). */
export const GHOST_IN_ROW = 'ghost-in-row -my-2.5 -mr-[calc(.5rem+var(--chevron-ink-in))] min-h-11! w-auto shrink-0 text-base';

/** A setting that is one of many: a row with its name and the closed select at its end. Stands in a BlockRows. */
export function CardSelect({ label, hint, title, value, onChange, children }: { label: string; hint?: ReactNode; title?: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  // One line without a hint: the lower key and value row (index.css).
  const keyValue = hint ? undefined : 'row-kv';
  return (
    <BlockRow label={label} hint={hint} className={keyValue}>
      <Select aria-label={label} title={title} value={value} onChange={(e) => onChange(e.target.value)} className={cn(GHOST_IN_ROW, 'text-sm font-semibold pointer-coarse:text-base')}>
        {children}
      </Select>
    </BlockRow>
  );
}

export interface Swatch {
  name: string;
  value: string;
  /** Who holds it: not to be had, marked with their initial. */
  taken?: string;
}

const HEX = /^#?([0-9a-f]{6})$/i;
/** A typed colour as #rrggbb, or null while it is not one yet. */
export const parseHex = (typed: string): string | null => {
  const m = HEX.exec(typed.trim());
  return m ? `#${m[1].toLowerCase()}` : null;
};

/** A 32 px square swatch (a touch screen's tap reaches 44), the chosen one ringed. */
const SWATCH = 'relative flex size-8 pointer-coarse:size-11 shrink-0 items-center justify-center rounded-lg border border-ink/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand';
const SWATCH_ON = 'outline-2 outline-offset-2 outline-brand';

/**
 * One colour grid on every card: square swatches in six columns from edge to
 * edge, the colour wheel (the system's colour picker) the last of them, so a
 * palette holds five colours, eleven or seventeen. The hex
 * field comes once the wheel was pressed, or while the colour is no swatch.
 */
export function ColourGrid({ label, swatches, value, onChange, valueName, hex = true, custom = true }: {
  label: string; swatches: readonly Swatch[]; value: string; onChange: (colour: string) => void;
  /** The chosen colour's name at the caption's right. */
  valueName?: string;
  hex?: boolean;
  /** The wheel, for any colour; off where only the swatches may be had (the ruler). */
  custom?: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [wheel, setWheel] = useState(false);
  const lower = value.toLowerCase();
  const named = swatches.some((s) => s.value.toLowerCase() === lower);
  return (
    <>
      <Caption value={valueName}>{label}</Caption>
      <div
        role="radiogroup"
        aria-label={label}
        className="grid shrink-0 grid-cols-[repeat(6,2rem)] pointer-coarse:grid-cols-[repeat(6,2.75rem)] justify-between gap-y-u12"
      >
        {swatches.map((s) => {
          const on = s.value.toLowerCase() === lower;
          return (
            <button
              key={s.value + s.name}
              type="button"
              role="radio"
              aria-checked={on}
              aria-label={s.taken ? `${s.name}, taken by ${s.taken}` : s.name}
              title={s.taken ? `${s.name}, taken by ${s.taken}.` : s.name}
              disabled={!!s.taken}
              onClick={() => { setDraft(null); setWheel(false); onChange(s.value.toLowerCase()); }}
              className={cn(SWATCH, on && SWATCH_ON)}
              style={{ background: s.value }}
            >
              {s.taken && <span aria-hidden="true" className="text-sm font-semibold text-black/75 [text-box:trim-both_cap_alphabetic]">{[...s.taken][0]}</span>}
            </button>
          );
        })}
        {custom && <label
          title="Pick a custom color"
          className={cn(SWATCH, 'colour-wheel cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-brand', !named && SWATCH_ON)}
        >
          <input
            type="color"
            aria-label="Pick a custom color"
            value={/^#[0-9a-f]{6}$/.test(lower) ? lower : '#000000'}
            onClick={() => setWheel(true)}
            onChange={(e) => { setDraft(null); onChange(e.target.value.toLowerCase()); }}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
          />
        </label>}
      </div>
      {custom && hex && (wheel || (!named && swatches.length > 0)) && (
        <input
          type="text"
          aria-label="Custom color hex code"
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
          className="input-field h-11 w-28 shrink-0 font-mono text-sm pointer-coarse:text-base"
        />
      )}
    </>
  );
}

/**
 * Where a card or popover beside the rail goes: left of the rail (8 px),
 * aligned with its cell's bottom (`bottom`) or top, moved to stay inside the
 * map shown (the nearest [data-rail-area], less what covers the map where
 * that area is the whole of it), 8 px in from its edges and no wider than
 * what a cover on the left leaves. Placed inside the cell's own box
 * (RailCell), so a press on the cell stays inside.
 */
function useBesideRail(align: 'top' | 'bottom') {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ style: CSSProperties; before: number; after: number } | null>(null);
  const cover = useTableChrome((st) => st.mapCover);
  useLayoutEffect(() => {
    const el = ref.current;
    const cell = el?.parentElement;
    const rail = el?.closest('nav');
    const area = el?.closest<HTMLElement>('[data-rail-area]');
    if (!el || !cell || !rail || !area) return;
    // A centred rail's own box already stops short of the cover, bar the left one: that is measured from the map itself.
    const map = el.closest<HTMLElement>('[data-rail-area=""]') ?? area;
    const over = area.dataset.railArea === 'inset' ? NO_COVER : cover;
    // A scrolling rail clips what lies beside it: there the column is placed on the screen instead (MapRail keeps off blur, which would hold it).
    const out = getComputedStyle(rail).overflowY === 'auto';
    const place = () => {
      const c = cell.getBoundingClientRect();
      const r = rail.getBoundingClientRect();
      const box = area.getBoundingClientRect();
      const a = { top: box.top + over.top, bottom: box.bottom - over.bottom };
      const height = Math.max(0, a.bottom - a.top - 16);
      const top = a.top + 8 - c.top;
      setBox({
        style: { ...(out ? { position: 'fixed', top: a.top + 8, right: document.documentElement.clientWidth - r.left + 8 } : { top, right: c.right - r.left + 8 }), height, maxWidth: Math.max(0, r.left - 16 - map.getBoundingClientRect().left - cover.left) },
        // The room before and after the card along the column, which gives way first when the card is taller.
        before: align === 'top' ? Math.max(0, c.top - a.top - 8) : 0,
        after: align === 'bottom' ? Math.max(0, a.bottom - 8 - c.bottom) : 0,
      });
    };
    place();
    const watch = new ResizeObserver(place);
    watch.observe(area);
    watch.observe(rail);
    // Beside a scrolled rail the cell's place moves.
    if (out) rail.addEventListener('scroll', place);
    // The cell has glided to its place as the rail folded or unfolded (MapRail).
    rail.addEventListener('railsettled', place);
    return () => { watch.disconnect(); rail.removeEventListener('scroll', place); rail.removeEventListener('railsettled', place); };
  }, [align, cover]);
  return { ref, box };
}

/** How much of `boxes` lies under a card, or less than 8 px from it. */
const coveredBy = (card: Box, boxes: readonly Box[]) => boxes.reduce((sum, b) =>
  sum + Math.max(0, Math.min(card.x + card.width, b.x + b.width) - Math.max(card.x, b.x) + 8) * Math.max(0, Math.min(card.y + card.height, b.y + b.height) - Math.max(card.y, b.y) + 8), 0);

/** How far apart the places are that a card tries, in pixels. */
const STEP = 16;

/** The place nearest `home` in `room` where a card covers least of `boxes`. */
function clearPlace(home: Box, room: Box, boxes: readonly Box[]): { x: number; y: number } {
  let best = { x: home.x, y: home.y, covers: coveredBy(home, boxes), away: 0 };
  for (let x = home.x; x >= room.x; x -= STEP) {
    for (let y = room.y; y + home.height <= room.y + room.height; y += STEP) {
      const covers = coveredBy({ ...home, x, y }, boxes);
      const away = home.x - x + Math.abs(y - home.y);
      if (covers < best.covers || (covers === best.covers && away < best.away)) best = { x, y, covers, away };
    }
  }
  return best;
}

/**
 * A column beside the rail that holds a card or popover where useBesideRail says. `clearOf`: boxes worked on under it, in
 * pixels from the map view's corner; the card opens at the nearest place free of them and of `keepFree` (tokens, doors),
 * and looks for another once it grows or one of the boxes worked on comes under it: a token that walks there does not chase it.
 */
export function BesideRail({ align = 'bottom', clearOf, keepFree, children }: { align?: 'top' | 'bottom'; clearOf?: readonly Box[]; keepFree?: readonly Box[]; children: ReactNode }) {
  const { ref, box } = useBesideRail(align);
  const coverLeft = useTableChrome((st) => st.mapCover.left);
  // How far from its home beside the rail, and the tallest it was when that was chosen.
  const [moved, setMoved] = useState({ x: 0, y: 0, tall: 0 });
  // Without boxes (its way out) it stays.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- after every render, as the boxes, the view and the card's own height all move it; it moves only to cover less, so it ends
  useLayoutEffect(() => {
    const column = ref.current?.getBoundingClientRect();
    const view = ref.current?.closest('[data-rail-area=""]')?.getBoundingClientRect();
    const rail = ref.current?.closest('nav')?.getBoundingClientRect();
    const card = ref.current?.children[1].getBoundingClientRect();
    if (!clearOf || !box || !column || !view || !rail || !card) return;
    const { width, height } = card;
    const home = { x: rail.left - 8 - width - view.left, y: card.top - view.top - moved.y, width, height };
    const now = { ...home, x: home.x + moved.x, y: home.y + moved.y };
    const room = { x: coverLeft + 8, y: column.top - view.top - moved.y, width: home.x - coverLeft - 8, height: column.height };
    const grown = height > moved.tall + 1;
    const off = grown ? [...clearOf, ...(keepFree ?? [])] : clearOf;
    const fits = now.x >= room.x - 1 && now.y >= room.y - 1 && now.y + height <= room.y + room.height + 1;
    const covers = fits ? coveredBy(now, off) : Infinity;
    const place = covers > 0 ? clearPlace(home, room, [...clearOf, ...(keepFree ?? [])]) : now;
    const goes = covers > 0 && coveredBy({ ...home, ...place }, off) < covers;
    const next = { x: goes ? Math.round(place.x - home.x) : moved.x, y: goes ? Math.round(place.y - home.y) : moved.y, tall: Math.max(moved.tall, height) };
    if (next.x !== moved.x || next.y !== moved.y || next.tall !== moved.tall) setMoved(next);
  });
  return (
    <div
      ref={ref}
      className="pointer-events-none absolute z-40 flex flex-col"
      // Unplaced for the one frame before it is measured.
      style={box ? { ...box.style, translate: moved.x || moved.y ? `${moved.x}px ${moved.y}px` : undefined } : { visibility: 'hidden', top: 0, right: 0 }}
    >
      <div className="min-h-0" style={{ flex: align === 'top' ? `0 1 ${box?.before ?? 0}px` : '1 1 0' }} />
      <div className="pointer-events-auto flex max-h-full min-h-0 shrink-0 flex-col">{children}</div>
      <div className="min-h-0" style={{ flex: align === 'bottom' ? `0 1 ${box?.after ?? 0}px` : '1 1 0' }} />
    </div>
  );
}

export interface RailCardProps {
  title: string;
  /** One line under the title: what the card is for. */
  line?: string;
  /** The region's name, where it is not the title ("Drawing tools"). */
  label?: string;
  /** The title's tile (every card has one, rules §1 Type): a line icon, or a drawn symbol. */
  icon?: LucideIcon | ReactElement;
  onClose: () => void;
  /** The close button's name. */
  closeLabel?: string;
  /** The tour's anchor on the close button. */
  closeTour?: string;
  /** Under the header, fixed with it (GM tools' tabs). */
  tabs?: ReactNode;
  children: ReactNode;
  /** A phone's strip across the map's foot, rather than a card beside the rail. */
  strip?: boolean;
  /** Under the body, kept in view while it scrolls (Mapmaker's Done and Save). */
  foot?: ReactNode;
  /** The head's own events and classes, for a card dragged by it. */
  headProps?: HTMLAttributes<HTMLDivElement>;
  className?: string;
}

/** A rail card's width, for what keeps clear of it (`w-[21rem]` below). */
export const RAIL_CARD_REM = 21;

/**
 * A tool's card: the header (and tabs) fixed, the rest scrolling under them
 * with a fade where there is more. As a strip on a phone it is at most half
 * the map's height (the dock is its size container).
 */
export function RailCard({ title, line, label = title, icon: Icon, onClose, closeLabel = 'Close', closeTour, tabs, children, strip = false, foot, headProps, className }: RailCardProps) {
  // Its last 1rem is padding or the air under the last row (.row-list's margins): hidden alone, that is no more to show.
  const { ref: bodyCue, more } = useScrollMore<HTMLDivElement>(undefined, 'y', parseFloat(getComputedStyle(document.documentElement).fontSize) || 16);
  return (
    <section
      aria-label={label}
      className={cn(
        'pointer-events-auto flex min-h-0 flex-col text-ink',
        strip
          ? 'max-h-[50cqh] short:max-h-[45cqh] w-full border-t border-float-edge bg-surface shadow-[0_-10px_30px_var(--color-canvas)] pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))]'
          : cn(TABLE_CARD, 'max-h-full w-[21rem] max-w-[min(100%,calc(100vw-2rem))] border-0 px-4 ring-1 ring-float-edge'),
        className,
      )}
    >
      <div className="flex shrink-0 flex-col pt-u16">
        {/* The head as the spell area card's: the title's tile, then the X, whose box ends on the card's edge (CLOSE_BUTTON) and whose fill keeps 9 px from it. */}
        <div {...headProps} className={cn('-mx-u16 flex items-center gap-u12 px-u16 pb-u16', !tabs && 'border-b border-hairline', headProps?.className)}>
          {Icon && <TitleTile icon={Icon} className="bg-fill-on [&>svg]:size-5.5" />}
          {line ? (
            <div className="flex min-w-0 flex-1 flex-col gap-3 [&>*]:m-0 [&>*]:break-words [&>*]:[text-box:trim-both_cap_alphabetic]">
              <h3 className={cn('leading-6', CARD_TITLE_CLASS)}>{title}</h3>
              <p className="text-sm leading-5 text-ink-muted">{line}</p>
            </div>
          ) : <h3 className={cn('m-0 min-w-0 flex-1 break-words leading-6', CARD_TITLE_CLASS)}>{title}</h3>}
          <button type="button" data-tour={closeTour} onClick={onClose} aria-label={closeLabel} title={closeLabel} className={cn(CLOSE_BUTTON, '-my-0.5 -ml-u8')}>
            <X className="size-[1.125rem]" aria-hidden="true" />
          </button>
        </div>
        {tabs}
      </div>
      {/* Over a foot its bottom padding is the foot's own room, so what scrolls runs up to the buttons. Its scroll padding brings a focused control in with its ring, not cut off at the edge. */}
      <div ref={bodyCue} data-card-body="" className={cn('-mx-u16 flex min-h-0 flex-col gap-u8 overflow-x-hidden overflow-y-auto overscroll-contain scroll-py-u8 px-u16 pb-u16', tabs ? 'pt-u8' : 'pt-u24', !!foot && 'scroll-pb-u24 -mb-u16', scrollFade(more, { axis: 'y' }))}>
        {children}
      </div>
      {/* Its own padding lets a press through to what scrolls under it. */}
      {foot && <div className="pointer-events-none relative flex shrink-0 flex-col py-u16 *:pointer-events-auto">{foot}</div>}
    </section>
  );
}

/** A card's tabs (GM tools' Fog · Walls · Lights · Terrain): the sheet's tab bar (sheet-head/HeadTabs), a tab's count as its badge. */
export function CardTabs<T extends string>({ label, tabs, value, onChange }: { label: string; tabs: { value: T; label: string; icon: LucideIcon; count?: number; tour?: string }[]; value: T; onChange: (value: T) => void }) {
  return (
    <PressedTabs
      id={useId()}
      label={label}
      tabs={tabs.map((t) => ({ id: t.value, label: t.label, icon: t.icon, badge: t.count, tour: t.tour }))}
      active={value}
      onSelect={onChange}
      flush
      controls={null}
      className="-mx-u16"
      card
    />
  );
}
