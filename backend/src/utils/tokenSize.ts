/**
 * A token's size follows feet, not cells.
 *
 * A creature's footprint is fixed in feet (a Large creature is 10 ft across);
 * how many squares that is depends on the map's feet per square. Tokens store
 * squares, as they always did, so a token on a 5 ft map is exactly what it
 * was and no stored value is rewritten. The conversions live here: creature
 * sizes and token templates are kept as squares *at 5 ft per square*, and are
 * turned into the squares of the map they land on when they are placed; a
 * token already on a map is rescaled when that map's feet per square change
 * (rescaleTokenSize).
 *
 * The frontend and the MCP server keep their own copy of cellsForFeet.
 */

/** The squares per side the token schema allows (validators/tokens.ts). */
export const MIN_TOKEN_SIDE = 0.25;
export const MAX_TOKEN_SIDE = 10;

/** The feet per square creature and template sizes are written for. */
export const REFERENCE_FEET_PER_SQUARE = 5;

/** A creature size's footprint in feet, per side. */
export const SIZE_FEET: Record<string, number> = {
  Tiny: 2.5,
  Small: 5,
  Medium: 5,
  Large: 10,
  Huge: 15,
  Gargantuan: 20,
};

/** Squares per side for `feet` across on a map of `feetPerSquare`: in quarters, within the schema's range. */
export function cellsForFeet(feet: number, feetPerSquare: number): number {
  const quarters = Math.round((feet / feetPerSquare) * 4) / 4;
  return Math.min(MAX_TOKEN_SIDE, Math.max(MIN_TOKEN_SIDE, quarters));
}

/** A size written in squares at 5 ft each, as the squares of a map with `feetPerSquare`. */
export function sizeOnMap(size: { width: number; height: number }, feetPerSquare: number): { width: number; height: number } {
  return {
    width: cellsForFeet(size.width * REFERENCE_FEET_PER_SQUARE, feetPerSquare),
    height: cellsForFeet(size.height * REFERENCE_FEET_PER_SQUARE, feetPerSquare),
  };
}

/** A token's size after its map's feet per square changed from `from` to `to`: the same footprint in feet. */
export function rescaleTokenSize(size: { width: number; height: number }, from: number, to: number): { width: number; height: number } {
  return {
    width: cellsForFeet(size.width * from, to),
    height: cellsForFeet(size.height * from, to),
  };
}
