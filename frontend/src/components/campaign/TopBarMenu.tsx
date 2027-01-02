// ============================================
// The wide layout's top bar: its buttons, and the lists they open
// (As player ▾, ⋯).
//
// A list is a popover of buttons under its button, 240 px wide: it closes
// on a press outside it, on Escape (the keys go back to its button) and
// after one of its rows is pressed, unless the row keeps it open. The arrow
// keys move between its rows. Rows a map draws into it through a portal
// (stores/tableChromeStore.ts) count as its own. It is drawn on <body>
// (FloatingLayer), over the cards on the map.
// ============================================

import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type Ref, type RefObject } from 'react';
import { Check, ChevronDown, ChevronRight, type LucideIcon } from 'lucide-react';
import FloatingLayer from '@/components/ui/FloatingLayer';
import { cn } from '@/utils/cn';
import { windowOpen } from '@/utils/pageMarks';
import { useLongPress } from '@/hooks/useLongPress';
import { SHEET_MAX_HEIGHT_CLASS } from '@/constants/layout';

/** A top-bar button's look: 40 px with a mouse, 44 on a touch screen, text 14 px. */
export const BAR_BUTTON =
  'inline-flex shrink-0 items-center justify-center gap-1.5 h-10 min-w-10 pointer-coarse:h-11 pointer-coarse:min-w-11 px-3 rounded-xl ' +
  'text-sm font-medium text-ink whitespace-nowrap transition-colors hover:bg-ink/5 ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-50 disabled:cursor-not-allowed';
/** A ghost icon button of the floating bar from tablet width, 44 px square. */
export const BAR_ICON =
  'inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-ink-secondary transition-colors hover:bg-fill hover:text-ink ' +
  'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand disabled:opacity-50 disabled:cursor-not-allowed';
/** Pressed: a list open, or what it chose running (As player). */
export const BAR_BUTTON_ON = 'bg-brand/20! text-brand-ink font-semibold shadow-[inset_0_0_0_1px_var(--color-brand)]';

/**
 * While `open`, a press outside `root` or Escape calls `close`; Escape
 * hands the keys back to `returnTo`. `layer`: what stands outside `root` in
 * the page but belongs to it (a list drawn on <body>).
 */
export function useDismiss(open: boolean, root: RefObject<HTMLElement | null>, close: () => void, returnTo?: RefObject<HTMLElement | null>, layer?: RefObject<HTMLElement | null>) {
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!open) return;
    const onPress = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node) && !layer?.current?.contains(e.target as Node)) closeRef.current();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      closeRef.current();
      returnTo?.current?.focus();
    };
    document.addEventListener('pointerdown', onPress);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPress);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, root, returnTo, layer]);
}

export interface MenuRowProps {
  icon?: LucideIcon;
  /** A game element's own symbol in the icon's place, 18 px. */
  symbol?: ReactNode;
  label: string;
  onSelect: () => void;
  /** Opens more (a submenu or a dialog): a chevron at the end. */
  more?: boolean;
  /** Pressed, as a choice that is on. */
  pressed?: boolean;
  /** The list stays open after the press (a submenu shown in its place). */
  keepOpen?: boolean;
  tour?: string;
  title?: string;
  /** 'danger': a way out, in red (Leave campaign). */
  tone?: 'plain' | 'brand' | 'danger';
  expanded?: boolean;
}

/** One row of a top-bar list: 40 px with a mouse, 44 on a touch screen. */
export function MenuRow({ icon: Icon, symbol, label, onSelect, more, pressed, keepOpen, tour, title, tone = 'plain', expanded }: MenuRowProps) {
  return (
    <button
      type="button"
      onClick={onSelect}
      data-tour={tour}
      data-menu-row=""
      data-keep-open={keepOpen || undefined}
      aria-pressed={pressed}
      aria-expanded={expanded}
      title={title}
      className={cn(
        'flex w-full items-center gap-3 min-h-8 pointer-coarse:min-h-11 px-4 py-2 text-left text-sm',
        'hover:bg-brand/10 focus-visible:bg-brand/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand',
        tone === 'danger' ? 'text-danger-ink' : tone === 'brand' || pressed ? 'text-brand-ink' : 'text-ink',
        pressed && 'font-semibold',
      )}
    >
      {Icon && <Icon className={cn('w-4 h-4 shrink-0', tone === 'danger' ? 'text-danger-ink' : tone === 'brand' || pressed ? 'text-brand-ink' : 'text-ink-muted')} aria-hidden="true" />}
      {symbol && <span className="grid size-4.5 shrink-0 place-items-center text-ink-muted" aria-hidden="true">{symbol}</span>}
      <span className="min-w-0 flex-1 break-words [text-box:trim-both_cap_alphabetic]">{label}</span>
      {more && <ChevronRight className="w-4 h-4 shrink-0 text-ink-muted" aria-hidden="true" />}
    </button>
  );
}

/**
 * A row of a list with marks (Mistwarden: the View menu): the name, a line saying what it does (the row's description, not
 * its name) and, at the end, a check while it is on. `toggle` is an own on/off switch that keeps the list open; else it is
 * one of the list's single choices. `more` opens the choices behind it in the list's place.
 */
export function MenuChoice({ label, help, title, checked, onSelect, disabled, toggle = false, more = false }: {
  label: string; help?: string; title?: string; checked: boolean; onSelect: () => void; disabled?: boolean; toggle?: boolean; more?: boolean;
}) {
  const helpId = useId();
  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={disabled}
      data-menu-row=""
      data-keep-open={toggle || more || undefined}
      role={toggle ? 'switch' : undefined}
      aria-checked={toggle ? checked : undefined}
      aria-pressed={toggle || more ? undefined : checked}
      aria-label={label}
      aria-describedby={help ? helpId : undefined}
      title={title}
      className={cn(
        'mx-1 flex w-[calc(100%-.5rem)] items-center gap-3 rounded-lg px-3 py-2.5 text-left text-base text-ink',
        help ? 'min-h-14' : 'min-h-11',
        'hover:bg-brand/10 focus-visible:bg-brand/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand',
        'disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-transparent',
        checked && !toggle && 'bg-fill-on',
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block break-words [text-box:trim-both_cap_alphabetic]">{label}</span>
        {help && <span id={helpId} className="mt-u12 block text-sm text-ink-muted [text-box:trim-both_cap_alphabetic]">{help}</span>}
      </span>
      {more ? <ChevronRight className="size-5 shrink-0 text-ink-muted" aria-hidden="true" />
        : checked && <Check className="size-4 shrink-0 text-brand-ink" aria-hidden="true" />}
    </button>
  );
}

/** A line between groups of rows. */
export function MenuSeparator({ inset }: { inset?: boolean }) {
  return <div className={cn('my-1 h-px bg-hairline', inset && 'mx-3')} role="separator" />;
}

/** A small heading over a group of rows, with a `note` on what they do. */
export function MenuHeading({ children, note }: { children: ReactNode; note?: string }) {
  return (
    <div className={cn('px-4 pt-u12 pb-u8 only:pb-u12 text-sm text-ink-muted', note && 'pointer-fine:pb-u16')}>
      <div className={cn('[text-box:trim-both_cap_alphabetic]', note && 'font-semibold text-ink-secondary')}>{children}</div>
      {note && <div className="mt-u12 text-balance [text-box:trim-both_cap_alphabetic]">{note}</div>}
    </div>
  );
}

export interface TopBarMenuProps {
  /** The button's name, and the list's. */
  label: string;
  icon: LucideIcon;
  /** Words on the button beside the icon; none: an icon button. */
  text?: string;
  /** An icon button drawn as the floating bar's (BAR_ICON), from tablet width. */
  framed?: boolean;
  /** Drawn pressed while closed too (As player while a preview runs). */
  pressed?: boolean;
  /** A dot on the button: something it sets is not as it starts (Mistwarden: the View menu's switches). */
  dot?: boolean;
  /** A small point from the list up to the button (Mistwarden: the View menu, wider than the button's corner). */
  pointer?: boolean;
  disabled?: boolean;
  title?: string;
  tour?: string;
  /** The list's side: under the button's left edge, or its right edge. */
  align?: 'left' | 'right';
  className?: string;
  /** The list's own classes, such as a wider list, or where a sheet stops. */
  listClassName?: string;
  /** The list rises from the foot of the screen as a sheet, over a backdrop, rather than dropping under the button (a phone). */
  sheet?: boolean;
  /** The rows; given `close`, for a row that keeps the list open and closes it later. */
  children: ReactNode | ((close: () => void) => ReactNode);
  /** What a click does (the Undo arrow); the list then opens by a right click, a long press or the menu key. */
  onPress?: () => void;
  /** Told as the list opens and closes. */
  onOpenChange?: (open: boolean) => void;
  buttonRef?: Ref<HTMLButtonElement>;
}

export default function TopBarMenu({
  label, icon: Icon, text, framed = false, pressed = false, dot = false, pointer = false, disabled, title, tour, align = 'left', className, listClassName, sheet = false, children, onPress, onOpenChange, buttonRef,
}: TopBarMenuProps) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();

  const setShown = (shown: boolean) => {
    setOpen(shown);
    onOpenChange?.(shown);
  };
  const close = () => setShown(false);
  const { takeContextMenu, ...press } = useLongPress(() => setShown(true));
  const closeRef = useRef(close);
  closeRef.current = close;

  useDismiss(open, root, close, button, list);
  // Under the button, wherever it stands: the bar's other buttons come and go.
  const [place, setPlace] = useState({ top: 0, side: 0, room: 0 });
  // What waits at the page's edge (the tour's offer) would lie over the list.
  useEffect(() => (open ? windowOpen(document.body) : undefined), [open]);
  useLayoutEffect(() => {
    if (!open || sheet) return;
    const measure = () => {
      const at = button.current!.getBoundingClientRect();
      const width = document.documentElement.clientWidth;
      const side = align === 'right' ? width - at.right : at.left;
      // No wider than the page beside its button, 8 px from the far edge: it stays flush with it (the Undo arrow on a phone).
      const next = { top: at.bottom, side, room: width - side - 8 };
      setPlace((was) => (was.top === next.top && was.side === next.side && was.room === next.room ? was : next));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  });
  // A row pressed closes the list, rows a map portals in included: their
  // clicks reach this element in the page, though not in React's tree.
  useEffect(() => {
    if (!open) return;
    const panel = list.current;
    const onClick = (e: MouseEvent) => {
      const row = (e.target as Element).closest('button');
      // After the click has gone through the page: a window the row opens
      // closes on a click outside it, and a row taken out of the page first
      // would count as outside. A row inside a part marked keep-open (a
      // group of switches) keeps it open too.
      if (row && !row.closest('[data-keep-open]')) setTimeout(() => closeRef.current());
    };
    panel?.addEventListener('click', onClick);
    panel?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    return () => panel?.removeEventListener('click', onClick);
  }, [open]);

  const moveFocus = (e: React.KeyboardEvent) => {
    // Taken by a control in the list (a switch's segments move with the arrows).
    if (e.defaultPrevented) return;
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    const rows = Array.from(list.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? []);
    if (rows.length === 0) return;
    e.preventDefault();
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1
      : e.key === 'ArrowDown' ? (at + 1) % rows.length : (at - 1 + rows.length) % rows.length;
    rows[next].focus();
  };

  return (
    <div ref={root} className={cn('relative shrink-0', className)}>
      <button
        ref={(el) => {
          button.current = el;
          if (typeof buttonRef === 'function') buttonRef(el);
          else if (buttonRef) buttonRef.current = el;
        }}
        type="button"
        onClick={onPress && !open ? onPress : () => setShown(!open)}
        {...(onPress && { ...press, onContextMenu: (e: React.MouseEvent) => { if (takeContextMenu(e)) return; e.preventDefault(); setShown(true); } })}
        disabled={disabled}
        aria-label={label}
        aria-haspopup="true"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        title={title ?? label}
        data-tour={tour}
        className={cn(framed ? BAR_ICON : BAR_BUTTON, (open || pressed) && BAR_BUTTON_ON, !text && !framed && 'px-0', dot && 'relative')}
      >
        <Icon className={cn(framed ? 'w-[18px] h-[18px]' : 'w-4 h-4', 'shrink-0')} aria-hidden="true" />
        {dot && <span aria-hidden="true" data-testid="menu-dot" className="absolute -top-1 -right-1 size-2.5 rounded-full bg-accent ring-2 ring-surface" />}
        {text && <span>{text}</span>}
        {text && <ChevronDown className="-ml-0.5 w-3 h-3 shrink-0 text-ink-muted" strokeWidth={3} aria-hidden="true" />}
      </button>
      {open && (
        <FloatingLayer>
          {pointer && !sheet && (
            <span aria-hidden="true" className="fixed z-81 size-2.5 rotate-45 border-l border-t border-float-edge bg-surface" style={{ top: place.top + 2, [align]: place.side + 14 }} />
          )}
          {/* A sheet's backdrop: a press on it closes the sheet and reaches nothing under it. */}
          {sheet && <div aria-hidden="true" onClick={close} className={cn('fixed inset-x-0 top-0 z-79 bg-black/40', listClassName)} />}
          <div
            ref={list}
            data-side={sheet ? 'top' : undefined}
            id={listId}
            role="group"
            aria-label={label}
            onKeyDown={moveFocus}
            className={cn(
              'fixed z-80 overflow-y-auto border-float-edge bg-surface',
              sheet
                ? `inset-x-0 top-auto! ${SHEET_MAX_HEIGHT_CLASS} overscroll-contain rounded-t-2xl border-t pb-2 shadow-[0_-10px_25px_var(--color-canvas)] [&_[data-menu-row]]:min-h-13`
                : 'max-h-[calc(100dvh-var(--notice-h,0px)-4rem)] py-1 rounded-xl border shadow-[0_10px_25px_var(--color-canvas)]',
              listClassName ?? (sheet ? undefined : 'w-60'),
            )}
            style={sheet ? undefined : { top: place.top + 6, [align]: place.side, maxWidth: place.room }}
          >
            {sheet && <div aria-hidden="true" className="mx-auto mt-2 mb-1 h-1 w-9 rounded-full bg-ink/25" />}
            {typeof children === 'function' ? children(close) : children}
          </div>
        </FloatingLayer>
      )}
    </div>
  );
}
