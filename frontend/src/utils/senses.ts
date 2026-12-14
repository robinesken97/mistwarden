// Added for Mistwarden on 2026-12-14.
/**
 * What a character's sheet says of a sense, for the token editor's "Sheet: 60 ft"
 * hint and its Apply button (C-p09a). Pure: it reads a 5E sheet (or its effects)
 * and answers in feet, and says what that is on a map as squares.
 *
 * Darkvision: the sheet's own `darkvisionFeet` (the species' number, or typed),
 * or a `sense` modifier of its features, items in use and active effects, or of
 * the effects `applied` from outside, the strongest of them. Blindsight and
 * truesight have no sheet field of their own, so only those modifiers give them.
 * Senses never add up: the farthest counts.
 */

import { collectModifiers } from './rules/effects/evaluate';
import type { Effect } from './rules/effects/model';

export type TokenSense = 'darkvision' | 'blindsight' | 'truesight';

/** The same bound the token schema puts on a sight radius, in squares. */
const MAX_SENSE_SQUARES = 200;

/** The feet a sheet (and the effects on it) gives of a sense; 0 for none or for anything that is not a sheet. */
export function sheetSenseFeet(sheet: unknown, sense: TokenSense, applied?: readonly Effect[]): number {
  const own = sense === 'darkvision' && sheet && typeof sheet === 'object' ? (sheet as { darkvisionFeet?: unknown }).darkvisionFeet : 0;
  let best = typeof own === 'number' && Number.isFinite(own) && own > 0 ? own : 0;
  for (const { modifier: m } of collectModifiers({ sheet, applied })) {
    if (m.kind === 'sense' && m.sense === sense && Number.isFinite(m.feet) && m.feet > best) best = m.feet;
  }
  return best;
}

/** Feet as squares on a map of this scale, as the server converts them (routes/characters.ts); not rounded: 60 ft at 25 ft a square is 2.4. */
export function senseSquares(feet: number, feetPerSquare: number): number {
  return Math.min(MAX_SENSE_SQUARES, Math.max(0, feet / (feetPerSquare || 5)));
}

/** The hint for one sense: what the sheet says in feet, as squares on this map, and whether the token already has it. Null when the sheet says nothing. */
export function senseHint(
  sheet: unknown,
  sense: TokenSense,
  tokenSquares: number | null | undefined,
  feetPerSquare: number,
  applied?: readonly Effect[]
): { feet: number; squares: number; isSet: boolean } | null {
  const feet = sheetSenseFeet(sheet, sense, applied);
  if (feet <= 0) return null;
  const squares = senseSquares(feet, feetPerSquare);
  return { feet, squares, isSet: Math.abs((tokenSquares ?? 0) - squares) < 1e-9 };
}
