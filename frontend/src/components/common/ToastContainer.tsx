// ============================================
// ToastContainer — renders the stacked toast queue
// Consumes ToastContext to display multiple simultaneous notifications.
// ============================================

import { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useMotionExit } from '@/utils/motion';
import { useToastStack } from '@/contexts/ToastContext';
import type { ToastItem } from '@/contexts/ToastContext';
import { ToastFace } from '@/components/Toast';
import { useTableChrome } from '@/stores/tableChromeStore';
import { cn } from '@/utils/cn';
import { useStatBlockCards } from '@/components/campaign/map/statCardSlots';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { PHONE_QUERY, SIDEWAYS_QUERY } from '@/constants/layout';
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
  }, [toast.id, toast.duration, onDismiss]);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: 60, scale: 0.95 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      exit={cardExit}
      transition={{ duration: 0.2 }}
    >
      <ToastFace type={toast.type} message={toast.message} onClose={() => onDismiss(toast.id)} closeLabel="Dismiss notification" />
    </motion.div>
  );
}

// ============================================
// Container
// ============================================

export default function ToastContainer() {
  const { toasts, dismissToast } = useToastStack();
  // What covers the map from the top: 0 away from the table.
  const table = useTableChrome((s) => s.mapCover.top);
  const left = useTableChrome((s) => s.mapCover.left);
  const coverRight = useTableChrome((s) => s.mapCover.right);
  const rail = useTableChrome((s) => s.rail);
  const block = useStatBlockCards((s) => s.cards.length > 0);
  const phone = useMediaQuery(PHONE_QUERY);
  const sideways = useMediaQuery(SIDEWAYS_QUERY);
  // The width an open stat block takes on the right: the toasts stand in the middle of what is left, clear of its head.
  // shortcut: an upright phone's block is a sheet from below, whose head a toast can cover for its few seconds.
  const taken = !table || !block || phone ? '0px' : sideways ? '22rem' : `(${coverRight + rail + 24}px + 22.5rem)`;
  // As the prompts: beside a sideways sheet there is room only over an open panel.
  const coverLeft = block && sideways ? 0 : left;
  // In the top cards' row where they leave room, else under them.
  const header = useTableChrome((s) => s.headerRoom);
  const place = header && !phone
    ? { top: header.top, left: (header.left + header.right) / 2, maxWidth: header.right - header.left - 16 }
    : { top: table + 8, left: `calc((100% + ${coverLeft}px - ${taken}) / 2)`, maxWidth: `calc(100% - ${coverLeft}px - ${taken} - 1rem)` };

  return (
    // 8 px inside both edges of a narrow screen. At the table in the top cards'
    // row where they leave room, else in the middle under them and their banner.
    <div
      ref={setToastHost}
      aria-label="Notifications"
      className={cn('fixed z-9998 flex flex-col items-center gap-2 pointer-events-none', table ? '-translate-x-1/2 max-w-[calc(100vw-1rem)]' : 'top-4 right-4 max-w-[calc(100vw-2rem)]', table && phone ? 'w-[calc(100vw-1rem)] [&>div]:w-full' : 'w-max')}
      style={table ? place : undefined}
    >
      <AnimatePresence mode="sync">
        {toasts.map((toast) => (
          <div key={toast.id} className="pointer-events-auto">
            <ToastCard toast={toast} onDismiss={dismissToast} />
          </div>
        ))}
      </AnimatePresence>
    </div>
  );
}
