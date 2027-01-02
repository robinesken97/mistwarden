// ============================================
// Toast Notification Component
// Displays temporary notification messages
// Auto-dismisses after timeout
// ============================================

import { useEffect, useRef, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { useMotionExit } from '@/utils/motion';
import { useToastHost } from '@/components/common/toastHost';
import { TABLE_CARD } from '@/constants/layout';
import { cn } from '@/utils/cn';
import { asSentence } from '@/utils/format';
import Button from '@/components/ui/Button';
import { X, CheckCircle, AlertCircle, Info, AlertTriangle } from 'lucide-react';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

const TOAST_KIND: Record<ToastType, [typeof Info, string]> = {
  success: [CheckCircle, 'text-success-ink'],
  error: [AlertCircle, 'text-danger-ink'],
  warning: [AlertTriangle, 'text-warning-ink'],
  info: [Info, 'text-info-ink'],
};

/** A notice as a card of the table's family: only its symbol carries the kind's colour. One look for this toast and ToastContainer's. */
export function ToastFace({ type, message, action, onClose, closeLabel }: { type: ToastType; message: string; /** One button beside the words; the press also closes the notice, unless it `waits` (ToastContext). */ action?: { label: string; onClick: () => void | Promise<void>; waits?: true }; onClose: () => void; closeLabel: string }) {
  const [Icon, tone] = TOAST_KIND[type] ?? TOAST_KIND.info;
  const [busy, setBusy] = useState(false);
  const act = () => {
    if (!action!.waits) { onClose(); void action!.onClick(); return; }
    setBusy(true);
    void Promise.resolve(action!.onClick()).finally(() => setBusy(false));
  };
  // A notice is a sentence, whoever wrote it: many of the server's refusals come without a period.
  // From its capitals to the last baseline; Safari 17 has no text-box: the same trim out of the 20 px line box.
  const words = <span className="block [text-box:trim-both_cap_alphabetic] not-supports-[text-box:trim-both_cap_alphabetic]:-my-[.3125rem]">{message && asSentence(message)}</span>;
  return (
    // One line is as tall as the top cards' row (52 px with its border), more have 12 px of ink above and below (the words' 9 and the card's own 3); a phone's with a button has 12 px round the button and covers the card behind it.
    <div role="alert" aria-live="assertive" aria-atomic="true" className={cn(TABLE_CARD, 'flex min-h-13 min-w-[min(22.5rem,100%)] max-w-full items-center gap-3 py-[0.1875rem] pr-[0.1875rem] pl-4 text-ink', action && 'max-sm:py-3')}>
      <Icon data-tone={type} className={cn('size-5 shrink-0', tone)} aria-hidden="true" />
      {action ? (
        // Beside the words where they keep 8 rem, else under them (a phone).
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-3.5 py-0.5">
          <p className="min-w-32 flex-1 text-sm text-balance wrap-break-word max-sm:-my-0.5 sm:py-1.75">{words}</p>
          {/* 36 px tall from 640 on, also where a page asks for 44 on touch: 8 px to the card's edge, the press area stays 44. */}
          <Button variant="soft" className="-my-0.5 shrink-0 sm:h-9 sm:min-h-0! sm:touch-hit" disabled={busy} onClick={act}>{action.label}</Button>
        </div>
      ) : <p className="min-w-0 flex-1 py-2.25 text-sm text-balance wrap-break-word">{words}</p>}
      <button type="button" onClick={onClose} aria-label={closeLabel} className={cn('touch-target inline-flex size-11 shrink-0 items-center justify-center rounded-xl text-ink-secondary hover:bg-ink/10 hover:text-ink focus-visible:outline-2 focus-visible:outline-brand', action && '-ml-2')}>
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
  /** One button beside the words. */
  action?: { label: string; onClick: () => void | Promise<void>; waits?: true };
}

export default function Toast({
  message,
  type = 'info',
  duration = 5000,
  onClose,
  show,
  action,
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
          className={host ? 'pointer-events-auto max-w-[min(28rem,calc(100vw-2rem))]' : 'fixed top-4 left-1/2 z-9998 w-max max-w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2'}
        >
          <ToastFace type={type} message={message} action={action} onClose={onClose} closeLabel="Close notification" />
        </motion.div>
      )}
    </AnimatePresence>
  );
  return host ? createPortal(toast, host) : toast;
}

// ============================================
// Toast Hook for Easy Usage
// ============================================

export interface ToastState {
  show: boolean;
  message: string;
  type: ToastType;
  /** A question's answer: the notice stays until it is answered or closed. */
  action?: ToastProps['action'];
}

export function useToast() {
  const [toast, setToast] = useState<ToastState>({
    show: false,
    message: '',
    type: 'info',
  });

  const showToast = useCallback((message: string, type: ToastType = 'info', action?: ToastState['action']) => {
    setToast({ show: true, message, type, action });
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
