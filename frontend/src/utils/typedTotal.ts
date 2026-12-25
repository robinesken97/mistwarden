// Added for Mistwarden on 2026-12-25.
/** A total rolled with real dice, as the player typed it: null where it is none the server takes (backend validators/typedRoll.ts). */
export function typedTotal(text: string): number | null {
  const total = /^-?\d{1,2}$/.test(text) ? Number(text) : NaN;
  return total >= -20 ? total : null;
}
