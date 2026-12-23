// ============================================
// Toast Notification Component
// Displays temporary notification messages
// Auto-dismisses after timeout
// ============================================

import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useMotionExit } from '@/utils/motion';
import { useToastHost } from '@/components/common/toastHost';
import { TABLE_CARD } from '@/constants/layout';
import { cn } from '@/utils/cn';
import { X, CheckCircle, AlertCircle, Info, AlertTriangle } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

/** A notice's least width on a screen that has it (the table's header row keeps that much free). */
export const TOAST_MIN_REM = 22.5;

const TOAST_KIND: Record<ToastType, [typeof Info, string]> = {
  success: [CheckCircle, 'text-success-ink'],
  error: [AlertCircle, 'text-danger-ink'],
  warning: [AlertTriangle, 'text-warning-ink'],
  info: [Info, 'text-info-ink'],
};

/** A notice as a card of the table's family: only its symbol carries the kind's colour. One look for this toast and ToastContainer's. */
export function ToastFace({ type, message, onClose, closeLabel }: { type: ToastType; message: string; onClose: () => void; closeLabel: string }) {
  const [Icon, tone] = TOAST_KIND[type] ?? TOAST_KIND.info;
  return (
    <div role="alert" aria-live="assertive" aria-atomic="true" className={cn(TABLE_CARD, 'flex min-h-13 min-w-[min(22.5rem,100%)] max-w-full items-center gap-3 py-1 pr-1 pl-4 text-ink')}>
      <Icon data-tone={type} className={cn('size-5 shrink-0', tone)} aria-hidden="true" />
      <p className="min-w-0 flex-1 text-sm wrap-break-word">{message}</p>
      <button type="button" onClick={onClose} aria-label={closeLabel} className="touch-target inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-ink-secondary hover:bg-ink/10 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand">
        <X className="size-5" aria-hidden="true" />
      </button>
    </div>
  );
}

export interface ToastProps {
  message: string;
  type?: ToastType;
  duration?: number;
  onClose: () => void;
  show: boolean;
}

export default function Toast({
  message,
  type = 'info',
  duration = 5000,
  onClose,
  show,
}: ToastProps) {
  // The latest close function, so the timer runs from when the toast shows
  // and not from the last time its page drew: a page that hands over a new
  // function each draw kept restarting it.
  const closeLatest = useRef(onClose);
  const host = useToastHost();
  const toastExit = useMotionExit({ opacity: 0, scale: 0.95 });
  useEffect(() => {
    closeLatest.current = onClose;
  });

  useEffect(() => {
    if (show && duration > 0) {
      const timer = setTimeout(() => {
        closeLatest.current();
      }, duration);

      return () => clearTimeout(timer);
    }
    return undefined;
  }, [show, duration]);

  const toast = (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0, y: -50, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={toastExit}
          transition={{ duration: 0.2 }}
          // In the app's one stack of notifications; without it (a page on its
          // own) above dialogs and side panels at the same spot. At most 448 px
          // wide, and 16 px inside both edges of a narrow screen.
          className={host ? 'pointer-events-auto max-w-[min(28rem,calc(100vw-2rem))]' : 'fixed top-4 right-4 z-9998 max-w-[min(28rem,calc(100vw-2rem))]'}
        >
          <ToastFace type={type} message={message} onClose={onClose} closeLabel="Close notification" />
        </motion.div>
      )}
    </AnimatePresence>
  );
  return host ? createPortal(toast, host) : toast;
}

// ============================================
// Toast Hook for Easy Usage
// ============================================

import { useState, useCallback } from 'react';

export interface ToastState {
  show: boolean;
  message: string;
  type: ToastType;
}

export function useToast() {
  const [toast, setToast] = useState<ToastState>({
    show: false,
    message: '',
    type: 'info',
  });

  const showToast = useCallback((message: string, type: ToastType = 'info') => {
    setToast({ show: true, message, type });
  }, []);

  const hideToast = useCallback(() => {
    setToast((prev) => ({ ...prev, show: false }));
  }, []);

  return {
    toast,
    showToast,
    hideToast,
  };
}
