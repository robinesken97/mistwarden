// ============================================
// The wide layout's map rail (MapCanvas): its cells, the popovers beside
// them, and the one-time hint for touch screens.
//
// A cell's name shows beside it: with a mouse on hover or keyboard focus,
// on a touch screen while a finger presses and holds it, which then does
// nothing else. The first three visits on a touch screen show "Press and hold
// for names" beside the rail until it is closed; once a name has been held up
// it does not come back.
//
// The top cell folds the rail away; folded, only it and the cells of what is
// on or open stand. The choice is kept on this device.
// ============================================

import { isValidElement, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type Ref, type RefObject, type CSSProperties } from 'react';
import { ChevronUp, X, type LucideIcon } from 'lucide-react';
import { TABLE_CARD } from '@/constants/layout';
import { optionalStorage } from '@/utils/optionalStorage';
import { cn } from '@/utils/cn';
import { useTableChrome } from '@/stores/tableChromeStore';
import { scrollFade, useScrollMore } from '@/components/ui/ScrollCue';
import { hintMotion } from '@/components/ui/slideAway';
import { useDismiss } from '../TopBarMenu';
import { useShowsFirst } from '@/hooks/useAfterPaint';
import { still, UNFOLD_MS } from '../../ui/Unfold';

/** How long a finger holds a cell before its name shows. */
const HOLD_MS = 500;
/** How long a held name stays after the finger lifts. */
const NAME_STAYS_MS = 1500;
/** How many visits have shown the hint. */
export const RAIL_HINT_KEY = 'mistwarden.railHintSeen';
const HINT_VISITS = 3;
export const RAIL_FOLDED_KEY = 'mistwarden.railFolded';

export interface RailCellProps {
  label: string;
  icon: LucideIcon;
  onClick: () => void;
  /** The tool's letter (map/keyboard.ts), said with its name. */
  shortcut?: string;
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

export function RailCell({ label, icon: Icon, onClick, shortcut, pressed: isPressed, expanded: isExpanded, quiet, disabled, tour, buttonRef, iconClassName, onNameHeld, children }: RailCellProps) {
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
  // A tool's own cell shows the press at once; the tool, which draws the map's whole component, comes right after that frame.
  const turns = isPressed !== undefined || (isExpanded !== undefined && !quiet);
  const [turned, press] = useShowsFirst(false);
  const pressed = turned ? isPressed !== undefined ? !isPressed : undefined : isPressed;
  const expanded = turned ? isExpanded !== undefined ? !isExpanded : undefined : isExpanded;
  const opened = expanded === true && !quiet;
  const on = pressed === true || opened;

  return (
    <div className="relative" data-rail-cell="">
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-keyshortcuts={shortcut}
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
          if (turns) press(true, onClick);
          else onClick();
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
          ref={hintMotion}
          role="tooltip"
          className="pointer-events-none absolute right-[calc(100%+8px)] top-1/2 -translate-y-1/2 z-70 whitespace-nowrap rounded-lg px-2.5 py-1 text-xs font-medium bg-ink text-canvas shadow-lg"
        >
          {label}{shortcut && ` (${shortcut})`}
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
    setState({ open, leaving: canMove() && open === null ? state.open : null, fresh: state.open === null });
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
  // For what goes by it elsewhere on the page (App, TableNoticeHost): a `:has()` would search the whole page at every change.
  useLayoutEffect(() => {
    if (leaving) return;
    document.body.toggleAttribute('data-rail-card', true);
    return () => { document.body.removeAttribute('data-rail-card'); };
  }, [leaving]);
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

/** The hint on a touch screen, left of the rail's top, on the first three visits. It waits while a table card or a notice is up: one thing at a time. */
export function useRailHint(coarse: boolean) {
  const [visits] = useState(() => Number(optionalStorage.getItem(RAIL_HINT_KEY)) || 0);
  const [closed, setClosed] = useState(false);
  const due = coarse && visits < HINT_VISITS;
  useEffect(() => {
    if (due) optionalStorage.setItem(RAIL_HINT_KEY, String(visits + 1));
  }, [due, visits]);
  return {
    shown: due && !closed,
    /** Closed for this visit. */
    close: () => setClosed(true),
    /** A name was held up: the hint has done its work. */
    dismiss: () => {
      setClosed(true);
      optionalStorage.setItem(RAIL_HINT_KEY, String(HINT_VISITS));
    },
  };
}

/** Names the rail on a touch screen; away while the tour speaks, whose ring would run through it. */
export function RailHint({ onDismiss }: { onDismiss: () => void }) {
  const covered = useTableChrome((st) => st.waiting > 0 || st.stripRoom > 0 || st.toastRoom > 0 || st.toastWaits);
  if (covered) return null;
  return (
    <div ref={hintMotion} className="absolute right-[calc(100%+8px)] top-0 z-30 flex h-11 [[data-touring]_&]:hidden items-center gap-2 whitespace-nowrap rounded-full border border-brand bg-surface/95 pl-4 text-sm font-medium text-brand-ink shadow-lg">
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

/** As Unfold: at once where nothing can move. */
const canMove = () => typeof HTMLElement.prototype.animate === 'function' && !still();

/**
 * The fold as a curtain: every cell stands still at full size while the card's
 * lower edge moves and what goes fades. A cell that stays fades the others out
 * first and then glides to its place under the fold cell; from two columns it
 * goes up first and then across, so no cell ever lies over another. Unfolding
 * is the same run backwards, so a press half way turns round where it stands.
 * True while it runs: the open rail stands for that long.
 */
function useCurtain(nav: RefObject<HTMLElement | null>, folded: boolean) {
  const [state, setState] = useState({ folded, moving: false });
  if (state.folded !== folded) setState({ folded, moving: canMove() });
  const runs = useRef<Animation[]>([]);
  useLayoutEffect(() => {
    const card = nav.current;
    if (!state.moving || !card) return;
    if (runs.current.length > 0) { runs.current.forEach((run) => run.reverse()); return; }
    const inner = card.querySelector<HTMLElement>('[data-rail-inner]')!;
    // What moves or goes: the fold cell, the cells and the lines.
    const items = [...inner.querySelectorAll<HTMLElement>('[data-rail-item]')];
    const stays = items.filter((el) => el.dataset.railItem === 'cell' && !el.hasAttribute('data-out'));
    card.removeAttribute('data-shut');
    const open = card.getBoundingClientRect();
    const from = items.map((el) => el.getBoundingClientRect());
    card.setAttribute('data-shut', '');
    const shut = card.getBoundingClientRect();
    const to = items.map((el) => el.getBoundingClientRect());
    card.removeAttribute('data-shut');
    const dw = open.width - shut.width;
    const rise = open.height - shut.height;
    const first = stays.length > 0 ? 0.35 : 0;
    const across = dw ? first + (1 - first) * 0.6 : 1;
    const run = (el: HTMLElement, frames: Keyframe[]) => el.animate(
      // A step of no length (no cell to wait for, one column) is left out.
      frames.filter((f, i) => i === 0 || f.offset! > frames[i - 1].offset!),
      { duration: UNFOLD_MS, easing: 'ease-out', fill: 'both' },
    );
    const size = (w: number, h: number, offset: number) => ({ width: `${w}px`, height: `${h}px`, offset });
    // A card open beside a cell is not to be cut off with the column.
    const left = inner.querySelector('[data-rail-slide]') ? '-999px' : '0px';
    const clip = (right: number, bottom: number, offset: number) => ({ clipPath: `inset(-999px ${right}px ${bottom}px ${left})`, offset });
    runs.current = [
      run(card, [size(open.width, open.height, 0), size(open.width, open.height, first), size(open.width, shut.height, across), size(shut.width, shut.height, 1)]),
      run(inner, [clip(0, 0, 0), clip(0, 0, first), clip(0, rise, across), clip(dw, rise, 1)]),
      ...items.map((el, i) => {
        if (el.hasAttribute('data-out')) {
          const gone = first || 1;
          // It stands where it stood while the card's left edge comes in.
          return run(el, [
            { opacity: 1, translate: '0px 0px', offset: 0 }, { opacity: 0, translate: '0px 0px', offset: gone },
            { opacity: 0, translate: '0px 0px', offset: Math.max(across, gone) }, { opacity: 0, translate: `${-dw}px 0px`, offset: 1 },
          ]);
        }
        const x = to[i].left - from[i].left - dw;
        const y = to[i].top - from[i].top;
        return run(el, [{ translate: '0px 0px', offset: 0 }, { translate: '0px 0px', offset: first }, { translate: `0px ${y}px`, offset: across }, { translate: `${x}px ${y}px`, offset: 1 }]);
      }),
    ];
    // Opening is the fold backwards.
    if (!state.folded) runs.current.forEach((r) => r.reverse());
    runs.current[0].onfinish = () => setState((s) => ({ ...s, moving: false }));
  }, [state, nav]);
  // Ahead of the paint, so what the run held and what now stands there never show together.
  useLayoutEffect(() => {
    if (state.moving) return;
    runs.current.forEach((run) => run.cancel());
    runs.current = [];
    // A card beside a cell is placed again (useBesideRail).
    nav.current?.dispatchEvent(new Event('railsettled'));
  }, [state.moving, state.folded, nav]);
  return state.moving;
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

/** More of a scrolling rail past this end: its symbols fade into its own surface, which stays whole (a mask would let the map through). */
const RailFade = ({ at, slim }: { at: 'top' | 'bottom'; slim: boolean }) => (
  // Over the rail's own 4 px of padding too.
  <div aria-hidden="true" data-rail-fade={at} className={cn('pointer-events-none sticky z-10 h-0 shrink-0', at === 'top' ? 'top-0' : 'bottom-0', !slim && (at === 'top' ? '-mb-1' : '-mt-1'))}>
    <div className={cn('absolute inset-x-0 h-13 from-surface to-transparent', at === 'top' ? '-top-1 bg-linear-to-b' : '-bottom-1 bg-linear-to-t')} />
  </div>
);

/**
 * The rail: the fold cell, a line, then the tools' cells, the GM's layers and
 * the view's, top to bottom in one column with a line between groups, or in two
 * (`twoColumns`): the tools inside, the GM's layers and the view outside, the
 * fold cell alone over both. Folded it is one short column.
 */
export function MapRail({ folded, onFold, onNameHeld, view, tools, gm, twoColumns, hint, slim = false, centred = false, openHeight = 0, scrolls = false, top = 0, right = 0, bottom = 0 }: MapRailProps) {
  const [t, g, v] = [tools, gm, view].map((group) => group.filter(Boolean));
  const nav = useRef<HTMLElement>(null);
  const moving = useCurtain(nav, folded);
  // Where its room is short it scrolls, and fades where there is more: a tool out of sight must not look gone.
  const { ref: cue, more } = useScrollMore<HTMLElement>(nav, 'y');
  const anyStays = [...t, ...g, ...v].some(staysOut);
  // A cell that goes with the keys on it (its tool put away, its card closed) hands them to the fold cell, not the page.
  const keys = useRef<Element | null>(null);
  useLayoutEffect(() => {
    const had = keys.current;
    if (!folded || !had || (had.isConnected && !had.closest('[inert]'))) return;
    keys.current = null;
    if (document.activeElement === document.body || document.activeElement === had) nav.current?.querySelector<HTMLElement>('[data-rail-item="fold"] button')?.focus({ preventScroll: true });
  });
  const gap = !slim && 'gap-1';
  const line = (key: string, out: boolean) => <div key={key} data-rail-item="line" data-out={out || undefined} className={cn('mx-1.5 h-px shrink-0', slim ? '-my-[0.5px] bg-hairline' : 'bg-ink/20')} aria-hidden="true" />;
  // A cell that goes is out of reach at once, and gone once the curtain is down.
  // `row` is its place in its column: folded, two columns line up by it (the nav's data-shut rule).
  const cell = (c: ReactNode, row: number) => {
    const out = !staysOut(c);
    if (folded && out && !moving) return null;
    return <div key={isValidElement(c) ? c.key : undefined} data-rail-item="cell" data-out={out || undefined} inert={folded && out} style={{ '--fold-order': row } as CSSProperties}>{c}</div>;
  };
  const column = (groups: ReactNode[][], key: string) => (
    <div key={key} data-rail-col="" className={cn('flex flex-col empty:hidden', gap)}>
      {groups.filter((p) => p.length > 0).flatMap((p, i, shown): ReactNode[] => {
        const above = shown.slice(0, i).flat().length;
        const cells = p.map((c, j) => cell(c, above + j));
        return i > 0 && (!folded || moving) ? [line(`${key}-${i}`, true), ...cells] : cells;
      })}
    </div>
  );
  const rail = (
    <nav
      ref={cue}
      aria-label="Map tools"
      // A token a finger lifts over the card goes back (MapCanvas).
      data-table-card={slim ? undefined : ''}
      data-rail-columns={twoColumns && !folded ? 2 : 1}
      data-shut={folded && !moving ? '' : undefined}
      onFocus={(e) => { keys.current = e.target.matches(':focus-visible') ? e.target : null; }}
      // In rem as the cells are (gap and padding 4 px, railLayout.ts), so a 4K screen's larger text scales it whole.
      className={cn(
        'z-30 flex items-start p-1',
        // Folded: what goes is not there, and two columns are one.
        '[&[data-shut]_[data-out]]:hidden [&[data-shut]_[data-rail-body]]:flex-col [&[data-shut]_[data-rail-col]]:contents [&[data-shut]_[data-rail-item=cell]]:[order:var(--fold-order,0)]',
        slim ? '[&[data-shut]_[data-rail-body]]:gap-0' : '[&[data-shut]_[data-rail-body]]:gap-1',
        slim
          ? 'rounded-xl border border-float-edge bg-surface shadow-lg'
          : cn(TABLE_CARD, FLOATING_CELLS, '[&_[data-on]]:bg-fill-on [&_[data-on]]:text-brand-ink [&_[data-on]]:shadow-none'),
        // Its cards stand over the token's bar, which comes later in the page (both z-30).
        centred ? 'relative pointer-events-auto' : 'absolute right-2 top-2 has-data-rail-slide:z-31',
        // Not for a rail that fits: its hint stands outside it, which a scrolling box would cut off.
        scrolls && cn('max-h-full overflow-y-auto overscroll-contain'),
      )}
      style={centred ? undefined : { marginTop: top || undefined, marginRight: right || undefined }}
    >
      {hint}
      <div data-rail-inner="" className={cn('flex flex-col', gap)}>
        {scrolls && (more === 'start' || more === 'both') && <RailFade at="top" slim={slim} />}
        {/* The press stays off the document, so folding leaves an open popover open. */}
        <div data-rail-item="fold" className="self-center" onPointerDown={(e) => e.stopPropagation()}>
          <RailCell label={folded ? 'Show tools' : 'Hide tools'} icon={ChevronUp} iconClassName={cn('transition-transform duration-180 ease-out', folded && 'rotate-180')} expanded={!folded} quiet tour="rail-fold" onNameHeld={onNameHeld} onClick={onFold} />
        </div>
        {(!folded || moving || anyStays) && t.length + g.length + v.length > 0 && line('top', !anyStays)}
        {/* In two, the tools stand inside (towards the map), the DM's and the view outside. */}
        <div data-rail-body="" className={cn('flex empty:hidden', twoColumns ? 'items-start gap-1' : cn('flex-col', gap))}>
          {twoColumns ? [column([t], 'inner'), column([g, v], 'outer')] : column([t, g, v], 'one')}
        </div>
        {scrolls && (more === 'end' || more === 'both') && <RailFade at="bottom" slim={slim} />}
      </div>
    </nav>
  );
  if (!centred) return rail;
  // A box as tall as the map shown (`inset`: already clear of what covers it), clear of a phone's notch on the right, the rail centred in it.
  return (
    <div data-rail-area="inset" className={cn('pointer-events-none absolute top-0 right-[max(0.5rem,env(safe-area-inset-right))] z-30 flex flex-col items-end has-data-rail-slide:z-31', scrolls && 'py-2')} style={{ top: top || undefined, bottom, right: right ? `calc(${right}px + 0.5rem)` : undefined }}>
      {/* Down to where the open rail stands centred. */}
      <div className="shrink-0" style={{ height: `max(0px, calc(50% - ${openHeight / 2}px))` }} />
      {rail}
    </div>
  );
}
