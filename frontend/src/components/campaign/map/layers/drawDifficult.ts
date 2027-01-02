// Added for Mistwarden on 2026-12-14 (p08 move-tele).
// ============================================
// The squares of difficult terrain the DM painted (Map.difficultCells, mock
// move-tele `.sq.df`): a sandy hatch at 45 degrees with a faint edge, over
// the grid and under the tokens, for everyone. A move into one costs double
// (utils/movementCost.ts). On a hex map they are hexes.
// The same hatch fills an area with difficult terrain (Spike Growth, Web;
// terrain mock 7), clipped to its outline: hatchArea, from drawAreas.ts.
// ============================================

import { cellCentre, cellOnMap, isHexGrid, type GridFrame } from '@/utils/tokenCentre';
import { corners } from './drawHitCells';
import type { GridCell } from '@/types/movement';
import { viewportFrame, type Viewport } from './types';

const HATCH = 'rgba(214, 176, 106, 0.55)';
const EDGE = 'rgba(214, 176, 106, 0.35)';

/** A stripe of 2 and a gap of 4 screen pixels, as the mock, but never finer than an eighth of a square. */
const stripeStep = (gridSize: number, zoom: number) => Math.max(6 / zoom, gridSize / 8);

/** The hatch's stripes over a box, in map pixels, at 45 degrees; the caller clips them. */
function stripes(ctx: CanvasRenderingContext2D, left: number, top: number, width: number, height: number, step: number): void {
  ctx.strokeStyle = HATCH;
  ctx.lineWidth = step / 3;
  ctx.beginPath();
  // Each stripe is a line x + y = c, c a whole number of steps: phased to the map, so neighbours' stripes meet.
  for (let c = Math.floor((left + top) / step) * step; c <= left + width + top + height; c += step) {
    ctx.moveTo(c - top - height, top + height);
    ctx.lineTo(c - top, top);
  }
  ctx.stroke();
}

/** The hatch inside an area with difficult terrain: the outline is traced and clipped by the caller (drawAreas.ts). */
export function hatchArea(ctx: CanvasRenderingContext2D, box: { minX: number; minY: number; maxX: number; maxY: number }, gridSize: number, zoom: number): void {
  stripes(ctx, box.minX, box.minY, box.maxX - box.minX, box.maxY - box.minY, stripeStep(gridSize, zoom));
}

/** The path of one hex, drawn in by `inset` map pixels at its corners. */
function traceHex(ctx: CanvasRenderingContext2D, cell: GridCell, frame: GridFrame, inset: number): void {
  const c = cellCentre(cell, frame);
  const k = 1 - (inset * Math.sqrt(3)) / frame.gridSize;
  ctx.beginPath();
  corners(cell, frame).forEach(([x, y], i) => ctx[i ? 'lineTo' : 'moveTo'](c.x + (x - c.x) * k, c.y + (y - c.y) * k));
  ctx.closePath();
}

export function drawDifficult(ctx: CanvasRenderingContext2D, cells: readonly GridCell[] | undefined, viewport: Viewport): void {
  if (!cells?.length) return;
  const frame = viewportFrame(viewport);
  const size = viewport.gridSize;
  const px = 1 / viewport.zoom;
  const step = stripeStep(size, viewport.zoom);
  ctx.save();
  if (isHexGrid(frame)) {
    // A hex is up to 2/√3 of the grid's size across its points.
    const wide = (size * 2) / Math.sqrt(3);
    for (const cell of cells) {
      if (!cellOnMap(cell, frame)) continue;
      const c = cellCentre(cell, frame);
      ctx.save();
      traceHex(ctx, cell, frame, 0);
      ctx.clip();
      stripes(ctx, c.x - wide / 2, c.y - wide / 2, wide, wide, step);
      ctx.restore();
      ctx.strokeStyle = EDGE;
      ctx.lineWidth = px;
      traceHex(ctx, cell, frame, px / 2);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }
  for (const cell of cells) {
    const c = cellCentre(cell, frame);
    const left = c.x - size / 2;
    const top = c.y - size / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, size, size);
    ctx.clip();
    stripes(ctx, left, top, size, size, step);
    ctx.restore();
    ctx.strokeStyle = EDGE;
    ctx.lineWidth = px;
    ctx.strokeRect(left + px / 2, top + px / 2, size - px, size - px);
  }
  ctx.restore();
}

/** The square under the DM's terrain brush (terrain mock 1): a 2 px accent outline, no fill. */
export function drawBrushSquare(ctx: CanvasRenderingContext2D, cell: GridCell, viewport: Viewport): void {
  const frame = viewportFrame(viewport);
  const c = cellCentre(cell, frame);
  const size = viewport.gridSize;
  const line = 2 / viewport.zoom;
  ctx.save();
  ctx.strokeStyle = 'rgb(186, 175, 230)';
  ctx.lineWidth = line;
  if (isHexGrid(frame)) {
    traceHex(ctx, cell, frame, line / 2);
    ctx.stroke();
  } else ctx.strokeRect(c.x - size / 2 + line / 2, c.y - size / 2 + line / 2, size - line, size - line);
  ctx.restore();
}
