// Added for Mistwarden on 2026-12-23.
/**
 * Whether two values hold the same: plain objects and arrays by what is in them, anything else by identity. The log builds all of
 * its blocks anew on every live event, so this is what lets `memo` leave the unchanged ones alone.
 */
export function sameData(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  const proto = Object.getPrototypeOf(a);
  if ((proto !== Object.prototype && proto !== Array.prototype) || Object.getPrototypeOf(b) !== proto) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length
    && keys.every((key) => key in b && sameData((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}
