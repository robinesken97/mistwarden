// Added for Mistwarden on 2026-12-07.
/** Most inspiration a sheet holds, as the server's schema allows. */
export const INSPIRATION_MAX = 99;

/** Inspiration as a count: legacy `true` is 1, `false` or missing 0, numbers clamped to 0-99. */
export function inspirationCount(value: unknown): number {
  if (value === true) return 1;
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(INSPIRATION_MAX, Math.max(0, Math.trunc(value)));
}

/**
 * The count after giving (+1) or taking (-1) one. Without the campaign's
 * "Inspiration as points" a character holds at most one, the rules default.
 */
export function adjustInspiration(value: unknown, delta: number, asPoints: boolean): number {
  const cap = asPoints ? INSPIRATION_MAX : 1;
  // A count kept from when points were on reads as one, so using it leaves none.
  return Math.min(cap, Math.max(0, Math.min(inspirationCount(value), cap) + delta));
}
