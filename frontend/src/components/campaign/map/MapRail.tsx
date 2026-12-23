// ============================================
// The wide layout's map rail (MapCanvas): its cells, the popovers beside
// them, and the one-time hint for touch screens.
//
// A cell's name shows beside it: with a mouse on hover or keyboard focus,
// on a touch screen while a finger presses and holds it, which then does
// nothing else. The first visit on a touch screen shows "Press and hold for
// names" beside the rail until it is closed or a name has been held up.
// ============================================

import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { X, type LucideIcon } from 'lucide-react';
import { TABLE_CARD } from '@/constants/layout';
import { optionalStorage } from '@/utils/optionalStorage';
import { cn } from '@/utils/cn';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { useDismiss } from '../TopBarMenu';

/** How long a finger holds a cell before its name shows. */
const HOLD_MS = 500;
/** How long a held name stays after the finger lifts. */
const NAME_STAYS_MS = 1500;
export const RAIL_HINT_KEY = 'mistwarden.railHintSeen';

export interface RailCellProps {
  label: string;
  /** Its icon, or `text` in a chip instead (a phone's zoom, whose tap fits the map). */
  icon?: LucideIcon;
  text?: string;
  onClick: () => void;
  /** A toggle's state: aria-pressed, and drawn pressed. */
  pressed?: boolean;
  /** A cell that opens a popover or card: aria-expanded, and drawn pressed while open. */
  expanded?: boolean;
  disabled?: boolean;
  tour?: string;
  spirit?: boolean;
  buttonRef?: Ref<HTMLButtonElement>;
  /** Told when a finger has held the cell up to its name. */
  onNameHeld?: () => void;
  /** What opens beside the cell (RailPopover). */
  children?: ReactNode;
}

export function RailCell({ label, icon: Icon, text, onClick, pressed, expanded, disabled, tour, spirit, buttonRef, onNameHeld, children }: RailCellProps) {
  const [named, setNamed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const held = useRef(false);
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);
  const showLater = (ms: number, then?: () => void) => {
    clear();
    timer.current = setTimeout(() => { setNamed(true); then?.(); }, ms);
  };
  const hideLater = (ms: number) => {
    clear();
    timer.current = setTimeout(() => setNamed(false), ms);
  };
  const on = pressed === true || expanded === true;

  return (
    <div className="relative" data-rail-cell="">
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-pressed={pressed}
        aria-expanded={expanded}
        // The floating tools card draws a pressed cell its own way (MapRail).
        data-on={on || undefined}
        data-tour={tour}
        disabled={disabled}
        onClick={() => {
          // A press held up to the name does nothing else.
          if (held.current) { held.current = false; return; }
          setNamed(false);
          onClick();
        }}
        onPointerEnter={(e) => { if (e.pointerType === 'mouse') showLater(400); }}
        onPointerLeave={(e) => { if (e.pointerType === 'mouse') { clear(); setNamed(false); } }}
        onPointerDown={(e) => {
          held.current = false;
          if (e.pointerType === 'mouse') return;
          showLater(HOLD_MS, () => { held.current = true; onNameHeld?.(); });
        }}
        onPointerUp={(e) => { if (e.pointerType !== 'mouse') { if (held.current) hideLater(NAME_STAYS_MS); else { clear(); } } }}
        onPointerCancel={() => { clear(); setNamed(false); }}
        onContextMenu={(e) => e.preventDefault()}
        onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) setNamed(true); }}
        onBlur={() => { clear(); setNamed(false); }}
        className={cn(
          'flex size-10 pointer-coarse:size-11 items-center justify-center rounded-[10px] transition-colors select-none [-webkit-touch-callout:none]',
          'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-40 disabled:cursor-not-allowed',
          on ? 'bg-brand/20 text-brand-ink shadow-[inset_0_0_0_1px_var(--color-brand)]' : 'hover:bg-ink/5',
          spirit ? 'text-spirit-ink' : !on && 'text-ink',
        )}
      >
        {Icon && <Icon className="w-4 h-4" aria-hidden="true" />}
        {text && (
          <span aria-hidden="true" className="rounded-full border border-ink/20 px-1.5 text-[0.8125rem] leading-5 text-ink-secondary tabular-nums">{text}</span>
        )}
      </button>
      {/* Not over what the cell opened beside it. */}
      {named && !expanded && !children && (
        <span
          role="tooltip"
          className="pointer-events-none absolute right-[calc(100%+8px)] top-1/2 -translate-y-1/2 z-70 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-medium bg-ink text-canvas shadow-lg"
        >
          {label}
        </span>
      )}
      {children}
    </div>
  );
}

/** The floating card's cells: 44 px for a mouse too, 20 px icons in secondary ink (app-rahmen). */
const FLOATING_CELLS = '[&_[data-rail-cell]>button]:size-11 [&_[data-rail-cell]>button]:rounded-xl [&_[data-rail-cell]>button.text-ink]:text-ink-secondary [&_[data-rail-cell]>button>svg]:size-5 [&_[data-rail-zoom]]:size-11 [&_[data-rail-zoom]]:rounded-xl';

const READOUT = 'flex size-10 pointer-coarse:size-11 items-center justify-center rounded-[10px] text-[0.8125rem] leading-4 text-ink-secondary tabular-nums';

/** The zoom in percent; a click lets any zoom be typed (Enter sets it, Escape leaves it). */
export function RailZoom({ zoom, onSet }: { zoom: number; onSet: (percent: number) => void }) {
  const [editing, setEditing] = useState(false);
  const cancelled = useRef(false);
  const percent = Math.round(zoom * 100);
  if (editing) {
    return (
      <input
        autoFocus
        aria-label="Zoom in percent"
        data-rail-zoom=""
        inputMode="numeric"
        defaultValue={percent}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          else if (e.key === 'Escape') { cancelled.current = true; e.currentTarget.blur(); }
        }}
        onBlur={(e) => {
          const typed = parseFloat(e.currentTarget.value);
          if (!cancelled.current && Number.isFinite(typed) && typed > 0) onSet(typed);
          cancelled.current = false;
          setEditing(false);
        }}
        className={`${READOUT} border border-brand bg-paper px-0 text-center text-ink outline-hidden pointer-coarse:text-base`}
      />
    );
  }
  return (
    <button type="button" data-rail-zoom="" aria-label={`Zoom ${percent}%, click to type a zoom`} onClick={() => setEditing(true)}
      className={`${READOUT} hover:bg-ink/5 focus-visible:outline-2 focus-visible:outline-brand`}>
      {percent}%
    </button>
  );
}

/** A card left of its cell, top-aligned with it; Escape or a press outside closes it. */
export function RailPopover({ label, onClose, children, className }: { label: string; onClose: () => void; children: ReactNode; className?: string }) {
  const root = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  // A press on the cell itself toggles it shut there, not here; the cell
  // takes the keys back on Escape. The popover may sit in a box inside the
  // cell's (BesideRail), so the cell is found by its mark.
  const cellRoot = useRef<HTMLElement | null>(null);
  useEffect(() => {
    cellRoot.current = root.current?.closest<HTMLElement>('[data-rail-cell]') ?? root.current?.parentElement ?? null;
    returnTo.current = cellRoot.current?.querySelector('button') ?? null;
  }, []);
  useDismiss(true, cellRoot, onClose, returnTo);
  // One taller than the map scrolls (the GM's Grid), and fades where there is more.
  const { ref: cue, more } = useScrollMore(root, 'y');
  return (
    <div
      ref={cue}
      role="group"
      aria-label={label}
      className={cn(
        'absolute right-[calc(100%+8px)] top-0 z-40 w-60 py-1 rounded-xl border border-float-edge bg-surface shadow-[0_10px_25px_var(--color-canvas)]',
        className,
        scrollFade(more, { axis: 'y' }),
      )}
    >
      {children}
    </div>
  );
}

/** The one-time hint on a touch screen, left of the rail's top. */
export function useRailHint(coarse: boolean) {
  const [seen, setSeen] = useState(() => optionalStorage.getItem(RAIL_HINT_KEY) === '1');
  const dismiss = () => {
    setSeen(true);
    optionalStorage.setItem(RAIL_HINT_KEY, '1');
  };
  return { shown: coarse && !seen, dismiss };
}

export function RailHint({ onDismiss }: { onDismiss: () => void }) {
  return (
    <div className="absolute right-[calc(100%+8px)] top-0 z-30 flex h-11 items-center gap-2 whitespace-nowrap rounded-full border border-brand bg-surface/95 pl-4 text-sm font-medium text-brand-ink shadow-lg">
      Press and hold for names.
      <button type="button" onClick={onDismiss} aria-label="Close hint" className="inline-flex size-11 items-center justify-center rounded-full text-ink-muted hover:text-ink">
        <X className="w-4 h-4" aria-hidden="true" />
      </button>
    </div>
  );
}

export interface MapRailProps {
  view: ReactNode[];
  tools: ReactNode[];
  gm: ReactNode[];
  twoColumns: boolean;
  hint?: ReactNode;
  /** A phone's rail: the lines between groups sit inside the gaps, adding no height. Elsewhere a card of the table's floating family. */
  slim?: boolean;
  /** Centred on the map's right edge (tablet, phone) rather than at its top. */
  centred?: boolean;
  /** A centred rail taller than its room scrolls in it. */
  scrolls?: boolean;
  /** How much of the map is covered at its top and its right edge; the rail stands clear of it. */
  top?: number;
  right?: number;
  /** The same at the foot, which a centred rail stays above. */
  bottom?: number;
}

/**
 * The rail: the view's cells, the tools' and the GM's layers, in one column
 * with a line between groups, or in two (`twoColumns`). The floating card's
 * two read as its one column does: down the left one, then down the right. A
 * phone's have the tools inside, the view and the GM's layers outside.
 */
export function MapRail({ view, tools, gm, twoColumns, hint, slim = false, centred = false, scrolls = false, top = 0, right = 0, bottom = 0 }: MapRailProps) {
  const groups = [view, tools, gm].map((g) => g.filter(Boolean));
  const line = (key: string) => <div key={key} className={cn('mx-1.5 h-px shrink-0', slim ? '-my-[2.5px] bg-hairline' : 'bg-ink/20')} aria-hidden="true" />;
  const column = (parts: ReactNode[][], key: string) => (
    <div key={key} className="flex flex-col gap-1">
      {parts.filter((p) => p.length > 0).flatMap((p, i) => (i > 0 ? [line(`${key}-${i}`), ...p] : p))}
    </div>
  );
  const [v, t, g] = groups;
  const columns = () => {
    if (!twoColumns) return column(groups, 'one');
    if (slim) return [column([t], 'inner'), column([v, g], 'outer')];
    let room = Math.ceil(groups.flat().length / 2);
    const left = groups.map((group) => { const cells = group.slice(0, room); room -= cells.length; return cells; });
    return [column(left, 'left'), column(groups.map((group, i) => group.slice(left[i].length)), 'right')];
  };
  const rail = (
    <nav
      aria-label="Map tools"
      // A token a finger lifts over the card goes back (MapCanvas).
      data-table-card={slim ? undefined : ''}
      data-rail-columns={twoColumns ? 2 : 1}
      // In rem as the cells are (gap and padding 4 px, railLayout.ts), so a 4K screen's larger text scales it whole.
      className={cn(
        'z-30 flex gap-1 p-1',
        slim
          ? cn('rounded-xl border border-float-edge shadow-lg', scrolls ? 'bg-surface' : 'bg-surface/90 backdrop-blur-xs')
          : cn(TABLE_CARD, FLOATING_CELLS, '[&_[data-on]]:bg-fill-on [&_[data-on]]:text-brand-ink [&_[data-on]]:shadow-none'),
        centred ? 'relative pointer-events-auto' : 'absolute right-2 top-2',
        // Not for a rail that fits: its hint stands outside it, which a scrolling box would cut off.
        scrolls && 'max-h-full overflow-y-auto overscroll-contain',
      )}
      style={centred ? undefined : { marginTop: top || undefined, marginRight: right || undefined }}
    >
      {hint}
      {columns()}
    </nav>
  );
  if (!centred) return rail;
  // A box as tall as the map shown (`inset`: already clear of what covers it), clear of a phone's notch on the right, the rail centred in it.
  return (
    <div data-rail-area="inset" className={cn('pointer-events-none absolute top-0 right-[max(0.5rem,env(safe-area-inset-right))] z-30 flex items-center', scrolls && 'py-2')} style={{ top: top || undefined, bottom, right: right ? `calc(${right}px + 0.5rem)` : undefined }}>
      {rail}
    </div>
  );
}
