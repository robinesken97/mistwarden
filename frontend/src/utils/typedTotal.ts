// Added for Mistwarden on 2027-01-02.
// A d20 roll's whole total typed beside the button that would roll it (ui/TotalField), as the server takes it (validators/typedRoll.ts).

/** A whole total from -20 to 99; null for anything else. */
export function typedTotal(text: string): number | null {
  const total = /^-?\d{1,2}$/.test(text) ? Number(text) : NaN;
  return total >= -20 ? total : null;
}

export const TOTAL_HINT = 'Real dice? Type the total with your bonus.';
export const TOTAL_WRONG = 'A total is a whole number from -20 to 99.';
