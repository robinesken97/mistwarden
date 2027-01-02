// Added for Mistwarden on 2026-12-12.
/**
 * Fog follows the picture when the grid changes (explored ground does the
 * same with its finer parts: remapMemory, utils/exploredMemory.ts).
 *
 * Fog is one stored flag per grid square (FogState), so a change of the
 * grid's size, its offset, the frame or how the picture lies in it would
 * leave each flag on the same square number, now over another part of the
 * picture. Calibrating a grid on a picture with a printed grid moves the
 * squares by up to many squares at the far side. Each new square takes the
 * flag of the old square under its centre, as the picture lies, so what was
 * revealed stays revealed where it was; ground the old fog did not cover
 * is hidden.
 *
 * Painted squares (difficult terrain) follow the same way: remapCells.
 */

import { cellAt, cellCentre, cellOnMap, isHexGrid, squareOrigin, type GridFrame } from './tokenCentre';
import type { FogState } from '../types/walls';

type FogFrame = Pick<GridFrame, 'width' | 'height' | 'gridSize' | 'gridOffsetX' | 'gridOffsetY'>;

/** `index` kept within [0, count - 1]: the squares along the frame's edges reach to the edge. */
const within = (index: number, count: number) => Math.min(Math.max(index, 0), count - 1);

/**
 * `stored` for the grid `to`, from the grid `from`; kx and ky are what the
 * edit moved every map pixel by across and down (as for walls). Null when
 * `stored` is not a fog grid of `from`, which the next load rebuilds hidden.
 */
export function remapFog(stored: unknown, from: FogFrame, to: FogFrame, kx: number, ky: number): FogState | null {
  const old = stored as Partial<FogState> | null;
  if (!old || !Array.isArray(old.revealed) || old.fogCols !== from.width || old.fogRows !== from.height || old.revealed.length !== from.width * from.height) {
    return null;
  }
  const a = squareOrigin(from);
  const b = squareOrigin(to);
  const revealed = new Array<boolean>(to.width * to.height).fill(false);
  const frameW = to.width * to.gridSize;
  const frameH = to.height * to.gridSize;
  // A square's centre, the edge squares reaching to the edge of the frame.
  const centre = (i: number, count: number, origin: number, size: number, frame: number) =>
    ((i === 0 ? 0 : origin + i * size) + (i === count - 1 ? frame : origin + (i + 1) * size)) / 2;
  for (let row = 0; row < to.height; row++) {
    const y = centre(row, to.height, b.y, to.gridSize, frameH) / ky;
    const oldRow = within(Math.floor((y - a.y) / from.gridSize), from.height);
    for (let col = 0; col < to.width; col++) {
      const x = centre(col, to.width, b.x, to.gridSize, frameW) / kx;
      const oldCol = within(Math.floor((x - a.x) / from.gridSize), from.width);
      revealed[row * to.width + col] = old.revealed[oldRow * from.width + oldCol] === true;
    }
  }
  return { fogCols: to.width, fogRows: to.height, cellPx: to.gridSize, revealed };
}

/**
 * Painted squares (hexes), counted from the bottom as token positions are, for the grid `to`: each new square
 * is painted where the old one under its centre was. Unlike fog, ground the old frame did not cover stays bare.
 */
export function remapCells(cells: readonly { x: number; y: number }[], from: GridFrame, to: GridFrame, kx: number, ky: number): Array<{ x: number; y: number }> {
  const painted = new Set(cells.map((c) => `${c.x},${c.y}`));
  if (isHexGrid(from) || isHexGrid(to)) {
    const found: Array<{ x: number; y: number }> = [];
    // Hex lines lie closer than squares do: up to 2/√3 as many fit, and one more.
    const most = (count: number) => Math.ceil((count * 2) / Math.sqrt(3)) + 1;
    for (let y = 0; y < most(to.height); y++) {
      for (let x = 0; x < most(to.width); x++) {
        if (!cellOnMap({ x, y }, to)) continue;
        const c = cellCentre({ x, y }, to);
        const old = cellAt({ x: c.x / kx, y: c.y / ky }, from);
        if (painted.has(`${old.x},${old.y}`)) found.push({ x, y });
      }
    }
    return found;
  }
  const a = squareOrigin(from);
  const b = squareOrigin(to);
  const next: Array<{ x: number; y: number }> = [];
  for (let row = 0; row < to.height; row++) {
    const oldRow = Math.floor(((b.y + (row + 0.5) * to.gridSize) / ky - a.y) / from.gridSize);
    for (let col = 0; col < to.width; col++) {
      const oldCol = Math.floor(((b.x + (col + 0.5) * to.gridSize) / kx - a.x) / from.gridSize);
      if (painted.has(`${oldCol},${from.height - 1 - oldRow}`)) next.push({ x: col, y: to.height - 1 - row });
    }
  }
  return next;
}
