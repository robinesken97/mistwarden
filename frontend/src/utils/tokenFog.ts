// Added for Mistwarden on 2026-12-26.
/**
 * Which square of a map's painted fog a token stands in, and whether it lies under it: the one rule by which the server decides
 * who is sent a token (utils/spirit-layer.ts FogCover) and the DM's Player Preview draws it. Byte for byte the same on both sides.
 */
import { isHexGrid, squareOrigin, tokenCentre, type GridFrame } from './tokenCentre';

/** What the rule reads of a token; one stored without a place has none. */
export interface FoggedToken { position?: { x: number; y: number } | null; size?: { width: number; height: number } | null }

/**
 * The index of the fog square a token stands in, whatever its size: on a square map the square under its centre, on a hex map the
 * fog square under its hex's centre. Fog squares are counted from the top left, a token's place from the bottom left. Null for
 * a token stored without a place, and for one whose centre lies off the map.
 */
export function tokenFogCell(token: FoggedToken, frame: GridFrame): number | null {
  const { position } = token;
  if (!position) return null;
  const size = { width: token.size?.width ?? 1, height: token.size?.height ?? 1 };
  if (isHexGrid(frame)) {
    const at = tokenCentre({ position, size }, frame);
    const from = squareOrigin(frame);
    if (at.x < 0 || at.y < 0 || at.x > frame.width * frame.gridSize || at.y > frame.height * frame.gridSize) return null;
    const square = (px: number, count: number) => Math.min(Math.max(Math.floor(px / frame.gridSize), 0), count - 1);
    return square(at.y - from.y, frame.height) * frame.width + square(at.x - from.x, frame.width);
  }
  const [col, up] = [Math.ceil(position.x + size.width / 2) - 1, Math.ceil(position.y + size.height / 2) - 1];
  if (col < 0 || up < 0 || col >= frame.width || up >= frame.height) return null;
  return (frame.height - 1 - up) * frame.width + col;
}

/** Whether a token lies under the painted fog, `revealed` telling of a square whether it is open. One without a square does: nothing says it stands in the open. */
export function underPaintedFog(token: FoggedToken, frame: GridFrame, revealed: (cell: number) => boolean): boolean {
  const cell = tokenFogCell(token, frame);
  return cell === null || !revealed(cell);
}
