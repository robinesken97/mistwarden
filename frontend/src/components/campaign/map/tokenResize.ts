// ============================================
// A token's size, as the GM changes it on the map: the corner handle on the
// selected token and the token menu's Size select (½ × ½ to 4 × 4).
//
// A token's position is its bottom-left square and it is drawn upward from
// there (coords.ts), so a size alone would grow it up and to the right. The
// update keeps its top-left corner where it is, as the handle at its
// bottom-right corner draws it: the position comes down by as many rows as
// the token grows, kept on the map.
//
// Pure: no React, no DOM.
// ============================================

import type { Position, Size, Token } from '@/types';
import { clampTokenPosition, snapStepOf, snapToStep } from '@/utils/tokenCopy';
import { isHexGrid } from '@/utils/tokenCentre';
import { gridFrame, type MapGrid } from './layers/types';

/** The sizes the handle and the Size select offer, in squares a side (half a square is Tiny). */
export const TOKEN_SIZES = [0.5, 1, 2, 3, 4] as const;
export const MIN_TOKEN_SIZE = 0.5;
export const MAX_TOKEN_SIZE = 4;

/** "2 × 2", as the select and the handle's label name a size. */
export const sizeLabel = (size: Size) => `${size.width} × ${size.height}`;

/**
 * What to send to make `token` `cells` squares a side, or null when it is
 * that size already: the size, and the position when it has to move to keep
 * the top-left corner. A rider sends no position, since a rider's move takes
 * its mount along (the server's moveCoupled); it grows up and to the right.
 * On a hex map a token stands on one hex whatever its size.
 */
export function resizeUpdate(token: Pick<Token, 'position' | 'size' | 'mountedOn'>, cells: number, map: MapGrid & { snapTokens?: boolean }): { size: Size; position?: Position } | null {
  const size = { width: cells, height: cells };
  if (token.size.width === cells && token.size.height === cells) return null;
  if (token.mountedOn || isHexGrid(gridFrame(map))) return { size };
  const grown = clampTokenPosition({ x: token.position.x, y: token.position.y - (cells - token.size.height) }, size, map);
  // A token that crosses a square in size (Tiny to Small and back) lands on the new size's grid where the map snaps.
  const step = map.snapTokens !== false && snapStepOf(size) !== snapStepOf(token.size) ? snapStepOf(size) : 0;
  const position = step ? { x: snapToStep(grown.x, step, map.width - size.width), y: snapToStep(grown.y, step, map.height - size.height) } : grown;
  return position.x === token.position.x && position.y === token.position.y ? { size } : { size, position };
}

/**
 * The size a drag of the corner handle snaps to: the token's size when it
 * started, plus the whole squares the handle has come out (or gone in) along
 * the axis it moved furthest, from half a square (Tiny) to 4.
 */
export function snappedSize(startCells: number, dx: number, dy: number, cellPx: number): number {
  const along = Math.abs(dx) >= Math.abs(dy) ? dx : dy;
  const raw = startCells + (cellPx > 0 ? along / cellPx : 0);
  // Under a square it goes in halves, so a tap on a Tiny token's handle does not grow it.
  const cells = raw < 1 ? Math.round(raw * 2) / 2 : Math.round(raw);
  return Math.max(MIN_TOKEN_SIZE, Math.min(MAX_TOKEN_SIZE, cells));
}
