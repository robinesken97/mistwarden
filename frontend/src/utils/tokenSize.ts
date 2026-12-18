/**
 * A token's size follows feet, not squares (backend utils/tokenSize.ts keeps
 * the same rule). A creature's size is kept in squares at 5 ft each (Tiny 0.5,
 * Medium 1, Large 2); on a map of `feetPerSquare` its footprint in feet over
 * that is the squares it takes, in quarters from 0.25 to 10.
 */

import type { Size } from '@/types';

export const REFERENCE_FEET_PER_SQUARE = 5;

/** The squares per side for `feet` across on a map of `feetPerSquare`. */
export function cellsForFeet(feet: number, feetPerSquare: number): number {
  return Math.min(10, Math.max(0.25, Math.round((feet / feetPerSquare) * 4) / 4));
}

/** A size written at 5 ft per square, as the squares of a map with `feetPerSquare` (5 when unknown). */
export function sizeOnMap(size: Size, feetPerSquare = REFERENCE_FEET_PER_SQUARE): Size {
  return {
    width: cellsForFeet(size.width * REFERENCE_FEET_PER_SQUARE, feetPerSquare),
    height: cellsForFeet(size.height * REFERENCE_FEET_PER_SQUARE, feetPerSquare),
  };
}

/** A side as the server takes it: in quarters of a square, from 0.25 to 10. */
export function toQuarter(side: number): number {
  return cellsForFeet(side, 1);
}
