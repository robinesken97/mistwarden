// ============================================
// ToastContainer — renders the stacked toast queue
// Consumes ToastContext to display multiple simultaneous notifications.
// ============================================

import { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useMotionExit } from '@/utils/motion';
import { useToastStack } from '@/contexts/ToastContext';
import type { ToastItem } from '@/contexts/ToastContext';
import { ToastFace } from '@/components/Toast';
import { useTableChrome } from '@/stores/tableChromeStore';
import { cn } from '@/utils/cn';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { CARD_COLUMN, PHONE_QUERY } from '@/constants/layout';
import { setToastHost } from './toastHost';

// ============================================
// Individual Toast Card
// ============================================

function ToastCard({ toast, onDismiss }: { toast: ToastItem; onDismiss: (id: string) => void }) {
  const cardExit = useMotionExit({ opacity: 0, x: 60, scale: 0.9 });
  // Auto-dismiss timer. `onDismiss` is the provider's stable dismissToast, so
  // the timer runs once from when the card appears: a fresh function on each
  // draw restarted every card's timer whenever another message arrived.
  useEffect(() => {
    if (toast.duration <= 0) return;
    const timer = setTimeout(() => onDismiss(toast.id), toast.duration);
    return () => clearTimeout(timer);
  }, [toast, onDismiss]);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: 60, scale: 0.95 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      exit={cardExit}
      transition={{ duration: 0.2 }}
    >
      <ToastFace type={toast.type} message={toast.message} action={toast.action} onClose={() => { toast.action?.onClose?.(); onDismiss(toast.id); }} closeLabel="Dismiss notification" />
      {toast.action?.question}
    </motion.div>
  );
}

// ============================================
// Container
// ============================================

/** The widest a notice grows to stay on one line (the tour's with its button is 490); a longer one wraps in the column. */
const LINE_MAX = 512;

export default function ToastContainer() {
  const { toasts, dismissToast } = useToastStack();
  // What covers the map from the top: 0 away from the table.
  const table = useTableChrome((s) => s.mapCover.top);
  const mapTop = useTableChrome((s) => s.mapTop);
  const coverLeft = useTableChrome((s) => s.mapCover.left);
  const coverRight = useTableChrome((s) => s.mapCover.right);
  const rail = useTableChrome((s) => s.rail);
  const header = useTableChrome((s) => s.headerRoom);
  const slot = useTableChrome((s) => s.toastSlot);
  const phone = useMediaQuery(PHONE_QUERY);
  // At the table a notice stands in the top cards' row when it fits there on one line, else it is the topmost item of the card
  // column (a phone: under the top cards, full width), whose other items start below it (tableChromeStore `toastRoom`).
  const [inRow, setInRow] = useState(false);
  // A single notice's width on one line, where the column is too narrow for it: it takes that width, as far as there is room (0: the column's).
  const [line, setLine] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const ref = useCallback((el: HTMLDivElement | null) => { box.current = el; setToastHost(el); }, []);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !table) return undefined;
    const measure = () => {
      const faces = el.querySelectorAll<HTMLElement>('[role=alert]');
      let one = false;
      let wide = 0;
      if (faces.length === 1 && !phone) {
        // Its width with every word on one line, read and put back before anything is painted.
        const face = faces[0];
        const { width, minWidth, maxWidth } = face.style;
        Object.assign(face.style, { width: 'max-content', minWidth: '0', maxWidth: 'none' });
        wide = face.offsetWidth + 1; // offsetWidth rounds, half a pixel short would wrap it
        one = !!header && wide <= header.right - header.left - 15;
        Object.assign(face.style, { width, minWidth, maxWidth });
      }
      setInRow(one);
      setLine(one || wide > LINE_MAX ? 0 : wide);
      useTableChrome.setState({ toastRoom: !one && faces.length ? el.offsetHeight + 8 : 0, toastLeft: Math.round(el.getBoundingClientRect().left) });
    };
    measure();
    const added = new MutationObserver(measure);
    added.observe(el, { childList: true, subtree: true });
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    sized?.observe(el);
    return () => { added.disconnect(); sized?.disconnect(); useTableChrome.setState({ toastRoom: 0 }); };
  }, [table, header, phone, inRow, toasts, coverLeft, coverRight, rail]);

  const waits = toasts.some((toast) => toast.duration <= 0);
  useEffect(() => {
    useTableChrome.setState({ toastWaits: waits });
    return () => useTableChrome.setState({ toastWaits: false });
  }, [waits]);

  const under = mapTop + table + 8;
  const place = inRow && header
    ? { top: header.top, left: (header.left + header.right) / 2, maxWidth: header.right - header.left - 16 }
    // One that waits for an answer leaves a phone's map tools free too.
    : phone && !(rail && toasts.some((t) => t.duration === 0))
      ? { top: under, left: 8, right: 8 }
      // Left of the rail, where the column stands (TableNoticeHost, StatBlockCards), and never over an open panel's side.
      : { top: under, right: coverRight + (rail ? rail + 16 : 8), width: `min(max(${CARD_COLUMN.rem}rem, ${line}px), calc(100vw - ${coverLeft + coverRight + (rail ? rail + 16 : 8) + 8}px))` };

  // Away from the table a phone has no room beside the page's top cards: one that stays stands under them and covers nothing.
  const inPage = !table && phone && waits ? slot : null;
  const stack = (
    // 8 px inside both edges of a narrow screen. Away from the table as wide as its words need, between the page's top cards (24.5 rem at the right).
    <div
      ref={ref}
      aria-label="Notifications"
      className={cn('flex flex-col items-center gap-2 pointer-events-none', inPage ? 'relative z-10 mt-2' : 'fixed z-9998', inPage ? 'items-stretch' : !table ? 'top-2 left-1/2 w-[23.75rem] max-w-[calc(100vw-1rem)] sm:w-max sm:min-w-[23.75rem] sm:max-w-[clamp(23.75rem,calc(100vw-50rem),28rem)] -translate-x-1/2 items-stretch' : inRow ? 'w-max max-w-[calc(100vw-1rem)] -translate-x-1/2' : 'items-stretch')}
      style={table ? place : undefined}
    >
      <AnimatePresence mode="sync">
        {toasts.map((toast) => (
          // One that stays until it is answered gives way to an open dialog, a menu of the top bar or a card of the map's rail, which it would cover.
          <div key={toast.id} className={cn('pointer-events-auto', toast.duration <= 0 && '[body:is([data-window-open],[data-rail-card])_&]:hidden')}>
            <ToastCard toast={toast} onDismiss={dismissToast} />
          </div>
        ))}
      </AnimatePresence>
    </div>
  );
  return inPage ? createPortal(stack, inPage) : stack;
}
