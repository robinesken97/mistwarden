// ============================================
// The wide layout's map rail (MapCanvas): its cells, the popovers beside
// them, and the one-time hint for touch screens.
//
// A cell's name shows beside it: with a mouse on hover or keyboard focus,
// on a touch screen while a finger presses and holds it, which then does
// nothing else. The first visit on a touch screen shows "Press and hold for
// names" beside the rail until it is closed or a name has been held up.
//
// The top cell folds the rail away; folded, only it and the cells of what is
// on or open stand. The choice is kept on this device.
// ============================================

import { isValidElement, useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { ChevronUp, X, type LucideIcon } from 'lucide-react';
import { TABLE_CARD } from '@/constants/layout';
import { optionalStorage } from '@/utils/optionalStorage';
import { cn } from '@/utils/cn';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { useDismiss } from '../TopBarMenu';
import Unfold, { still, UNFOLD_MS } from '../../ui/Unfold';

/** How long a finger holds a cell before its name shows. */
const HOLD_MS = 500;
/** How long a held name stays after the finger lifts. */
const NAME_STAYS_MS = 1500;
export const RAIL_HINT_KEY = 'mistwarden.railHintSeen';
export const RAIL_FOLDED_KEY = 'mistwarden.railFolded';

export interface RailCellProps {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  /** A toggle's state: aria-pressed, and drawn pressed. */
  pressed?: boolean;
  /** A cell that opens a popover or card: aria-expanded, and drawn pressed while open. */
  expanded?: boolean;
  /** Says aria-expanded without being drawn pressed (the fold cell). */
  quiet?: boolean;
  disabled?: boolean;
  tour?: string;
  buttonRef?: Ref<HTMLButtonElement>;
  iconClassName?: string;
  /** Told when a finger has held the cell up to its name. */
  onNameHeld?: () => void;
  /** What opens beside the cell (RailPopover). */
  children?: ReactNode;
}

export function RailCell({ label, icon: Icon, onClick, pressed, expanded, quiet, disabled, tour, buttonRef, iconClassName, onNameHeld, children }: RailCellProps) {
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
  const opened = expanded === true && !quiet;
  const on = pressed === true || opened;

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
          !on && 'text-ink',
        )}
      >
        <Icon className={cn('w-4 h-4', iconClassName)} aria-hidden="true" />
      </button>
      {/* Not over what the cell opened beside it. */}
      {named && !opened && !children && (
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
const FLOATING_CELLS = '[&_[data-rail-cell]>button]:size-11 [&_[data-rail-cell]>button]:rounded-xl [&_[data-rail-cell]>button.text-ink]:text-ink-secondary [&_[data-rail-cell]>button>svg]:size-5';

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

/**
 * Which of the rail's cards is on its way out, and whether the one that stands
 * came out of nothing: going from one card to another does not slide twice.
 */
export function useRailSlide<K extends string>(open: K | null): { leaving: K | null; fresh: boolean } {
  const [state, setState] = useState<{ open: K | null; leaving: K | null; fresh: boolean }>({ open, leaving: null, fresh: false });
  if (state.open !== open) {
    // As Unfold: at once where nothing can move.
    const moves = typeof HTMLElement.prototype.animate === 'function' && !still();
    setState({ open, leaving: moves && open === null ? state.open : null, fresh: state.open === null });
  }
  useEffect(() => {
    if (!state.leaving) return;
    const done = setTimeout(() => setState((s) => ({ ...s, leaving: null })), UNFOLD_MS);
    return () => clearTimeout(done);
  }, [state.leaving]);
  return { leaving: open === null ? state.leaving : null, fresh: state.fresh };
}

/**
 * A card that comes and goes with a short slide from the rail (a phone's strip
 * from below) and a fade. While it leaves it shows what it showed, out of reach.
 */
export function RailSlide({ leaving, fresh, from, children }: { leaving: boolean; fresh: boolean; from: 'rail' | 'below'; children: ReactNode }) {
  const last = useRef(children);
  if (!leaving) last.current = children;
  return (
    <div
      data-rail-slide={leaving ? 'out' : 'in'}
      inert={leaving}
      className={cn(
        'flex min-h-0 flex-col transition-[translate,opacity] duration-180 ease-out',
        fresh && 'starting:opacity-0',
        fresh && (from === 'rail' ? 'starting:translate-x-2' : 'starting:translate-y-2'),
        // No translate at rest, which would hold a menu's fixed place inside the card.
        leaving && cn('pointer-events-none opacity-0', from === 'rail' ? 'translate-x-2' : 'translate-y-2'),
      )}
    >
      {leaving ? last.current : children}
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

/** Whether the rail is folded away, kept on this device; open at first. */
export function useRailFold() {
  const [folded, setFolded] = useState(() => optionalStorage.getItem(RAIL_FOLDED_KEY) === '1');
  const toggle = () => {
    setFolded(!folded);
    optionalStorage.setItem(RAIL_FOLDED_KEY, folded ? '0' : '1');
  };
  return { folded, toggle };
}

/** A cell that stays on a folded rail: its tool is on, or its card or popover stands beside it. */
function staysOut(cell: ReactNode): boolean {
  if (!isValidElement<RailCellProps>(cell)) return false;
  const { pressed, expanded, children } = cell.props;
  return !!(pressed || expanded || children);
}

export interface MapRailProps {
  folded: boolean;
  onFold: () => void;
  onNameHeld?: () => void;
  view: ReactNode[];
  tools: ReactNode[];
  gm: ReactNode[];
  twoColumns: boolean;
  hint?: ReactNode;
  /** A phone's rail: its cells touch and the lines between groups add no height. Elsewhere a card of the table's floating family. */
  slim?: boolean;
  /** Centred on the map's right edge (tablet, phone) rather than at its top. */
  centred?: boolean;
  /** A centred rail's height while open: it keeps that top edge folded, so the fold cell stays under the finger. */
  openHeight?: number;
  /** A centred rail taller than its room scrolls in it. */
  scrolls?: boolean;
  /** How much of the map is covered at its top and its right edge; the rail stands clear of it. */
  top?: number;
  right?: number;
  /** The same at the foot, which a centred rail stays above. */
  bottom?: number;
}

/**
 * The rail: the tools' cells, the GM's layers and the view's, top to bottom in
 * one column with a line between groups, or in two (`twoColumns`): the tools
 * inside, the GM's layers and the view outside. The fold cell heads it (in two,
 * the outer column); folded it is one short column.
 */
export function MapRail({ folded, onFold, onNameHeld, view, tools, gm, twoColumns, hint, slim = false, centred = false, openHeight = 0, scrolls = false, top = 0, right = 0, bottom = 0 }: MapRailProps) {
  const groups = [tools, gm, view].map((g) => g.filter(Boolean));
  const line = (key: string) => <div key={key} className={cn('mx-1.5 h-px shrink-0', slim ? '-my-[0.5px] bg-hairline' : 'bg-ink/20')} aria-hidden="true" />;
  // Each cell opens and closes on its own, so one that stays out glides to its place.
  const cell = (c: ReactNode) => <Unfold key={isValidElement(c) ? c.key : undefined} open={!folded || staysOut(c)}>{c}</Unfold>;
  const column = (parts: ReactNode[][], key: string) => (
    <div key={key} className={cn('flex flex-col empty:hidden', !slim && 'gap-1')}>
      {parts.filter((p) => p.length > 0).flatMap((p, i): ReactNode[] => {
        // The fold cell stands still.
        const cells = p === fold ? p : p.map(cell);
        return i > 0 ? [<Unfold key={`${key}-${i}`} open={!folded}>{line(`${key}-${i}`)}</Unfold>, ...cells] : cells;
      })}
    </div>
  );
  const [t, g, v] = groups;
  // The press stays off the document, so folding leaves an open popover open.
  const fold = [(
    <div key="fold" onPointerDown={(e) => e.stopPropagation()}>
      <RailCell label={folded ? 'Show tools' : 'Hide tools'} icon={ChevronUp} iconClassName={cn('transition-transform duration-180 ease-out', folded && 'rotate-180')} expanded={!folded} quiet tour="rail-fold" onNameHeld={onNameHeld} onClick={onFold} />
    </div>
  )];
  // In two, the tools stand inside (towards the map), the DM's and the view outside.
  const columns = () => {
    if (twoColumns) return [t.length > 0 && column([t], 'inner'), column([fold, g, v], 'outer')];
    return column([fold, ...groups], 'one');
  };
  const rail = (
    <nav
      aria-label="Map tools"
      // A token a finger lifts over the card goes back (MapCanvas).
      data-table-card={slim ? undefined : ''}
      data-rail-columns={twoColumns && (!folded || t.some(staysOut)) ? 2 : 1}
      // In rem as the cells are (gap and padding 4 px, railLayout.ts), so a 4K screen's larger text scales it whole.
      className={cn(
        'z-30 flex gap-1 p-1',
        slim
          ? 'rounded-xl border border-float-edge bg-surface shadow-lg'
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
    <div data-rail-area="inset" className={cn('pointer-events-none absolute top-0 right-[max(0.5rem,env(safe-area-inset-right))] z-30 flex flex-col items-end', scrolls && 'py-2')} style={{ top: top || undefined, bottom, right: right ? `calc(${right}px + 0.5rem)` : undefined }}>
      {/* Down to where the open rail stands centred. */}
      <div className="shrink-0" style={{ height: `max(0px, calc(50% - ${openHeight / 2}px))` }} />
      {rail}
    </div>
  );
}
