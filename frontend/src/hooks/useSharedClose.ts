// Added for Mistwarden on 2026-12-25.
import { useEffect, useEffectEvent } from 'react';

const listeners = new Set<(key: string) => void>();

/** Closes `key` in every view that shows it. */
export const closeEverywhere = (key: string) => listeners.forEach((listener) => listener(key));

/** A result that the sheet in the panel and the table's notice both hold: closed in one (`closeEverywhere`), it is closed here. */
export function useSharedClose(key: string, close: () => void) {
  const onClose = useEffectEvent((closed: string) => { if (closed === key) close(); });
  useEffect(() => {
    const listener = (closed: string) => onClose(closed);
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, []);
}
