// Added for Mistwarden on 2026-12-14.
import { useCallback, useRef, useState } from 'react';

/**
 * One request in flight per key: `run(key, work)` does nothing while the same
 * key's work is still running, and `pending(key)` says so, for a button's
 * `disabled`. Held in a ref as well as state, so a second click in the same
 * tick (before React re-renders the button disabled) is dropped too. A
 * double click, or a tap repeated before the server answers, sends once.
 * `work` may return nothing: the key is free again on the next microtask.
 */
export function usePending(): { pending: (key?: string) => boolean; run: <T>(key: string, work: () => T | Promise<T>) => Promise<T | undefined> } {
  const inFlight = useRef(new Set<string>());
  const [, setCount] = useState(0);
  const run = useCallback(async <T,>(key: string, work: () => T | Promise<T>): Promise<T | undefined> => {
    if (inFlight.current.has(key)) return undefined;
    inFlight.current.add(key);
    setCount((n) => n + 1);
    try {
      return await work();
    } finally {
      inFlight.current.delete(key);
      setCount((n) => n + 1);
    }
  }, []);
  const pending = useCallback((key = '') => inFlight.current.has(key), []);
  return { pending, run };
}
