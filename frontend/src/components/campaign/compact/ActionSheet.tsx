// ============================================
// ActionSheet: a menu as a sheet, on a narrow screen
//
// The token, door and character menus open in one of these on the compact
// layout, in place of the popover at the pointer: a modal sheet from the
// bottom of the screen (from the right on a phone held sideways, as the
// sheets come, the menu standing at the foot) with a header (what the menu is on, and a line
// about it) and an X, and the menu's rows (SheetMenuRows), in the look of
// the app's other sheets. It draws the same MenuItems as the desktop's popovers. A submenu's
// command opens its choices as a second page, under the submenu's name,
// with a row back to the first ("Back to" the sheet's title).
//
// It is a sheet as BottomSheet is (useSheet): a backdrop and the X close
// it, the focus trap holds the keyboard and gives Escape to it, its first
// item takes the focus, as the popover's does when the keyboard opened it,
// the browser's Back closes it, and it is a menu on the screen. It is drawn
// on the body at z-50, so one opened from a sheet is put on the body after
// that sheet and covers it. A press on an item closes it before the item
// runs, unless the item keeps the menu open. The popovers close on a click
// or a press anywhere in the window; a menu drawn as an action sheet leaves
// those closers off, or a press on a row that keeps the menu open would
// close it.
// ============================================

import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { PartsLine } from '@/components/ui/TermParts';
import { motion, useDragControls } from 'framer-motion';
import { ChevronLeft, X, type LucideIcon } from 'lucide-react';
import FloatingLayer from '@/components/ui/FloatingLayer';
import { submenuRows, type MenuItem, type MenuSubmenu } from '@/components/ui/menu';
import { cn } from '@/utils/cn';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { SIDEWAYS_QUERY } from '@/constants/layout';
import { SHEET_WIDTH, SheetBackdrop, useSheet, useSheetMotion } from './BottomSheet';
import SheetMenuRows, { SHEET_ROW } from './SheetMenuRows';
import { CLOSE_BUTTON_FLUSH } from '@/components/ui/Modal';
import { BlockHeader } from '@/components/ui/Block';
import { CARD_TITLE_CLASS } from '@/components/ui/PanelHeader';

export interface ActionSheetProps {
  open: boolean;
  /** What the menu is on, which names the sheet. */
  title: string;
  items: MenuItem[];
  /** Called by the X, the backdrop, Escape, the browser's Back and every item that does not keep the menu open. */
  onClose: () => void;
  /** A line under the title: whose it is, its hit points. */
  /** One part, or several with a short hairline between them. */
  subtitle?: string | readonly string[];
  /** Drawn before the title, 40 px as every head's: the token's picture, a TitleTile. */
  leading?: ReactNode;
  /**
   * Told, as the sheet opens, which edge of the screen it stands on and where
   * it begins, so the caller can keep what the menu is on in sight beside it.
   */
  onPlaced?: (edge: SheetEdge) => void;
}

/**
 * Where an open action sheet covers the screen from: its top, a page y, on a
 * sheet from the bottom; its left, a page x, on one from the right.
 */
export interface SheetEdge {
  side: 'bottom' | 'right';
  at: number;
}

/**
 * A menu whose first row is its heading, such as the door menu's state, as
 * an action sheet takes it: the heading as the sheet's title, its symbol
 * apart (`icon`), and the rest as its rows. A menu with no heading keeps its
 * rows and takes `fallback`.
 */
export function headedMenu(items: MenuItem[], fallback: string): { title: string; icon?: LucideIcon; items: MenuItem[] } {
  const [first, ...rest] = items;
  return first?.kind === 'heading' ? { title: first.label, icon: first.icon, items: rest } : { title: fallback, items };
}

export default function ActionSheet({ open, title, items, onClose, subtitle, leading, onPlaced }: ActionSheetProps) {
  const rootRef = useSheet(open, true, onClose);
  // Its root is laid out where the sheet ends up; only the card inside slides.
  const sideways = useMediaQuery(SIDEWAYS_QUERY);
  const placed = useEffectEvent((edge: SheetEdge) => onPlaced?.(edge));
  useLayoutEffect(() => {
    if (!open || !rootRef.current) return;
    const rect = rootRef.current.getBoundingClientRect();
    placed(sideways ? { side: 'right', at: rect.left } : { side: 'bottom', at: rect.top });
  }, [open, rootRef, sideways]);
  const motionProps = useSheetMotion(open, sideways ? 'right' : 'bottom');
  const drag = useDragControls();
  const titleId = useId();
  const pageRef = useRef<HTMLDivElement>(null);
  // The submenu whose choices are the page shown, by its command's id: read
  // from the items each time, so a wait that ends shows the choices.
  const [submenuId, setSubmenuId] = useState<string | null>(null);
  const submenu = items.find((item): item is MenuSubmenu => item.kind === 'command' && item.id === submenuId && item.children !== undefined);

  // A new page puts the focus on its first control, as opening the sheet does; going back, on the entry it came from.
  const [pageTurns, setPageTurns] = useState(0);
  const left = useRef<string | null>(null);
  useEffect(() => {
    if (pageTurns === 0) return;
    const page = pageRef.current;
    const entry = left.current === null ? null : page?.querySelector<HTMLButtonElement>(`button[data-tour="menu-${left.current}"]:not([disabled])`);
    // In view as well: the page scrolls, and the entry may stand below its foot.
    (entry ?? page?.querySelector<HTMLButtonElement>('button:not([disabled])'))?.focus({ preventScroll: !entry });
  }, [pageTurns]);
  const turnTo = (id: string | null) => {
    left.current = id === null ? submenuId : null;
    setSubmenuId(id);
    setPageTurns((n) => n + 1);
  };

  return (
    <FloatingLayer>
      <SheetBackdrop open={open} onClose={onClose} />
      <div
        ref={rootRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-action-sheet=""
        data-state={open ? 'open' : 'closed'}
        inert={!open}
        // Only the card takes a tap: one beside it, as above a
        // short menu in the sideways column, reaches the backdrop and closes.
        className={cn(
          'fixed z-50 pointer-events-none',
          sideways
            ? 'inset-y-0 right-0 w-88 max-w-full py-2 pl-2 pr-[calc(0.5rem+env(safe-area-inset-right))]'
            : `inset-x-0 bottom-0 px-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] ${SHEET_WIDTH}`
        )}
        // A held Enter that opened the menu must not press its first item,
        // which takes the focus as the sheet opens; as the popover's guard.
        onKeyDown={(event) => { if (event.key === 'Enter' && event.repeat) event.preventDefault(); }}
      >
        <motion.div
          {...motionProps}
          drag={sideways ? false : 'y'}
          dragControls={drag}
          dragListener={false}
          dragConstraints={{ top: 0, bottom: 0 }}
          dragElastic={{ top: 0, bottom: 1 }}
          onDragEnd={(_, { offset, velocity }) => { if (offset.y > 80 || velocity.y > 500) onClose(); }}
          className={cn('flex flex-col', sideways ? 'h-full justify-end' : 'max-h-[calc(100dvh-1rem)]')}>
          <div className={cn('relative flex min-h-0 flex-col overflow-hidden rounded-2xl border border-float-edge bg-surface shadow-2xl', open && 'pointer-events-auto')}>
            {!sideways && <span className="mx-auto mt-2 block h-[0.3125rem] w-10 shrink-0 rounded-full bg-ink/25" aria-hidden="true" />}
            {/* The handle's grip, over the head up to the X: a pull down closes the sheet. */}
            {!sideways && <div data-sheet-handle="" aria-hidden="true" onPointerDown={(event) => drag.start(event)} className="absolute inset-x-0 top-0 z-10 h-11 cursor-grab touch-none" />}
            <div className="relative flex min-h-0 flex-col">
            {/* 16 px of ink over and under the head, by the leading disc or, with none, by the title. */}
            <div className="flex shrink-0 items-center gap-3 border-b border-hairline py-4 pr-13 pl-4">
              {leading}
              <div className="flex min-w-0 flex-1 flex-col justify-center gap-3">
                <h2 id={titleId} className={cn('break-words leading-6 [text-box:trim-both_cap_alphabetic]', CARD_TITLE_CLASS)}>
                  {title}
                </h2>
                {subtitle && <PartsLine spoken parts={[subtitle].flat()} className="text-ink-muted" />}
              </div>
            </div>

            <div ref={pageRef} data-action-sheet-page="" className="min-h-0 overflow-y-auto overscroll-contain py-1">
              {submenu ? (
                <>
                  <button type="button" onClick={() => turnTo(null)} className={cn(SHEET_ROW, 'font-medium text-ink-secondary hover:bg-fill')}>
                    <ChevronLeft className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate">Back to {title}</span>
                  </button>
                  <BlockHeader as="p" tone="menu" className="sr-only">{submenu.label}</BlockHeader>
                  {submenu.busy?.active ? (
                    <p className="px-4 py-3 text-sm text-ink-muted">{submenu.busy.label}</p>
                  ) : (
                    <SheetMenuRows items={submenuRows(submenu.children)} onClose={onClose} />
                  )}
                </>
              ) : (
                <SheetMenuRows items={items} onClose={onClose} onOpenSubmenu={(item) => turnTo(item.id)} />
              )}
            </div>
            {/* After the rows, so the first of them takes the focus; drawn on the middle of the head's first line. */}
            <button type="button" onClick={onClose} aria-label="Close menu" className={cn(CLOSE_BUTTON_FLUSH, 'absolute! right-0 z-20', leading ? 'top-3.5' : 'top-px')}>
              <X aria-hidden="true" />
            </button>
            </div>
          </div>
        </motion.div>
      </div>
    </FloatingLayer>
  );
}
