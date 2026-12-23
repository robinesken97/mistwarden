// Added for Mistwarden on 2026-12-23.
// ============================================
// The one place toasts show: ToastContainer's box. A page's own Toast goes
// into it too, so two never lie on each other.
// ============================================

import { useSyncExternalStore } from 'react';

let host: HTMLElement | null = null;
const listeners = new Set<() => void>();
export function setToastHost(el: HTMLElement | null) {
  host = el;
  listeners.forEach((l) => l());
}
export const useToastHost = () => useSyncExternalStore(
  (l) => { listeners.add(l); return () => listeners.delete(l); },
  () => host,
);
