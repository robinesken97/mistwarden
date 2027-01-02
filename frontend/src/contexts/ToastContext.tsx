// ============================================
// ToastContext — Global toast notification system
// Replaces per-page toast state with a single stacking context consumed from anywhere.
// ============================================

import { createContext, useContext, useState, useCallback, useRef, ReactNode } from 'react';
import type { ToastType } from '@/components/Toast';

// ============================================
// Types
// ============================================

export interface ToastItem {
  id: string;
  message: string;
  type: ToastType;
  /** Auto-dismiss delay in ms; 0 = persist until closed manually */
  duration: number;
  /** One thing to do about it, a button beside the words; the toast goes with the press. */
  action?: ToastAction;
}

export interface ToastAction {
  label: string;
  onClick: () => void | Promise<void>;
  /** The toast stays, its button off until the promise of `onClick` is settled: for what could not be done again without it. Its caller takes it away by `toastId`. */
  waits?: true;
  /** What the toast asks before its work is done. Drawn with the toast, which outlives the page that showed it. */
  question?: ReactNode;
  /** The toast was closed by hand, with the action or without it. */
  onClose?: () => void;
  /** The toast's own id, for a caller that takes it away again (dismissToast); a newer toast of that id takes the older one's place. */
  toastId?: string;
}

interface ToastContextValue {
  toasts: ToastItem[];
  showToast: (message: string, type?: ToastType, duration?: number, action?: ToastAction) => void;
  dismissToast: (id: string) => void;
  /** Takes away every toast with an action: it was for the person who was signed in. */
  dropActions: () => void;
  /** Another number once they were dropped: what was begun before then has nobody left to tell. */
  signIn: () => number;
}

// ============================================
// Context
// ============================================

const ToastContext = createContext<ToastContextValue | null>(null);

// ============================================
// Provider
// ============================================

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const showToast = useCallback((
    message: string,
    type: ToastType = 'info',
    duration = 5000,
    action?: ToastAction
  ) => {
    const id = action?.toastId ?? `toast-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.filter((t) => t.id !== id), { id, message, type, duration, ...(action && { action }) }]);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const drops = useRef(0);
  const dropActions = useCallback(() => { drops.current += 1; setToasts((prev) => prev.filter((t) => !t.action)); }, []);
  const signIn = useCallback(() => drops.current, []);

  return (
    <ToastContext.Provider value={{ toasts, showToast, dismissToast, dropActions, signIn }}>
      {children}
    </ToastContext.Provider>
  );
}

// ============================================
// Hook
// ============================================

/**
 * Returns the global toast API.
 *
 * @example
 * const { showToast } = useToast();
 * showToast('Campaign created!', 'success');
 * showToast('Something went wrong', 'error');
 */
export function useToast(): Pick<ToastContextValue, 'showToast' | 'dismissToast' | 'signIn'> {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToast must be used inside <ToastProvider>');
  }
  return { showToast: ctx.showToast, dismissToast: ctx.dismissToast, signIn: ctx.signIn };
}

/** For a part that also stands where no provider is above (a sheet drawn on its own): nothing to say it to there. */
export function useOptionalToast(): ToastContextValue['showToast'] | undefined {
  return useContext(ToastContext)?.showToast;
}

/** For AuthContext, which some tests mount alone. */
export const useDropToastActions = (): ToastContextValue['dropActions'] | undefined => useContext(ToastContext)?.dropActions;

/** Internal hook used only by ToastContainer */
export function useToastStack(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error('useToastStack must be used inside <ToastProvider>');
  }
  return ctx;
}
