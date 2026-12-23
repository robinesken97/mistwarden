// ============================================
// ToastContainer — renders the stacked toast queue
// Consumes ToastContext to display multiple simultaneous notifications.
// ============================================

import { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useMotionExit } from '@/utils/motion';
import { X, CheckCircle, AlertCircle, Info, AlertTriangle } from 'lucide-react';
import { useToastStack } from '@/contexts/ToastContext';
import type { ToastItem } from '@/contexts/ToastContext';
import { TOAST_TONE } from '@/components/Toast';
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

  const { icon, styles } = getToastAppearance(toast.type);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, x: 60, scale: 0.95 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      exit={cardExit}
      transition={{ duration: 0.2 }}
    >
      <div
        role="alert"
        aria-live="assertive"
        aria-atomic="true"
        className={`border-2 ${styles} shadow-lg rounded-lg p-4 flex items-start gap-3 min-w-[min(280px,100%)] max-w-sm`}
      >
        <div className="shrink-0 mt-0.5" aria-hidden="true">
          {icon}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium wrap-break-word">{toast.message}</p>
        </div>
        <button
          onClick={() => onDismiss(toast.id)}
          className="shrink-0 ml-2 touch-target inline-flex items-center justify-center hover:opacity-70 transition-opacity focus:outline-hidden focus:ring-2 focus:ring-current rounded-sm"
          aria-label="Dismiss notification"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </motion.div>
  );
}

// ============================================
// Appearance helpers
// ============================================

function getToastAppearance(type: ToastItem['type']) {
  switch (type) {
    case 'success':
      return {
        icon: <CheckCircle className="w-5 h-5 text-success-ink" />,
        styles: TOAST_TONE.success,
      };
    case 'error':
      return {
        icon: <AlertCircle className="w-5 h-5 text-danger-ink" />,
        styles: TOAST_TONE.error,
      };
    case 'warning':
      return {
        icon: <AlertTriangle className="w-5 h-5 text-warning-ink" />,
        styles: TOAST_TONE.warning,
      };
    default:
      return {
        icon: <Info className="w-5 h-5 text-info-ink" />,
        styles: TOAST_TONE.info,
      };
  }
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

  return (
    // 16 px inside both edges of a narrow screen, such as a phone's, where a
    // card's own 384 px would reach the left edge. At the table, whose top
    // cards are there, in the middle under them and their banner.
    <div
      ref={setToastHost}
      aria-label="Notifications"
      className={cn('fixed z-9998 w-max max-w-[calc(100vw-2rem)] flex flex-col items-center gap-2 pointer-events-none', table ? '-translate-x-1/2' : 'top-4 right-4')}
      style={table ? { top: table + 8, left: `calc((100% + ${coverLeft}px - ${taken}) / 2)`, maxWidth: `calc(100% - ${coverLeft}px - ${taken} - 2rem)` } : undefined}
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
