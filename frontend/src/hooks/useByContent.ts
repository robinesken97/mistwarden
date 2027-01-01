// Added for Mistwarden on 2027-01-01.
import { useMemo } from 'react';

/**
 * A plain JSON value that stays the same object while what it says stays the same. Give it a value from `useMemo`: it is
 * written out again only when that one is another object.
 */
export function useByContent<T>(value: T): T {
  const text = useMemo(() => JSON.stringify(value), [value]);
  return useMemo(() => JSON.parse(text) as T, [text]);
}
