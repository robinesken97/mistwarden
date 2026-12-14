// Added for Mistwarden on 2026-12-14 (p08 move-tele).
// ============================================
// The squares of difficult terrain the DM painted (Map.difficultCells, mock
// move-tele `.sq.df`): a sandy hatch at 45 degrees with a faint edge, over
// the grid and under the tokens, for everyone. A move into one costs double
// (utils/movementCost.ts). Square grids only: the server counts no terrain
// on a hex map.
// ============================================

import { cellCentre } from '@/utils/tokenCentre';
import type { GridCell } from '@/types/movement';
import { viewportFrame, type Viewport } from './types';

const HATCH = 'rgba(214, 176, 106, 0.55)';
const EDGE = 'rgba(214, 176, 106, 0.35)';

export function drawDifficult(ctx: CanvasRenderingContext2D, cells: readonly GridCell[] | undefined, viewport: Viewport): void {
  if (!cells?.length || (viewport.gridType ?? 'square') !== 'square') return;
  const frame = viewportFrame(viewport);
  const size = viewport.gridSize;
  const px = 1 / viewport.zoom;
  // A stripe of 2 and a gap of 4 screen pixels, as the mock, but never finer than a tenth of a square.
  const step = Math.max(6 * px, size / 8);
  ctx.save();
  for (const cell of cells) {
    const c = cellCentre(cell, frame);
    const left = c.x - size / 2;
    const top = c.y - size / 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, top, size, size);
    ctx.clip();
    ctx.strokeStyle = HATCH;
    ctx.lineWidth = step / 3;
    ctx.beginPath();
    for (let d = -size; d < size * 2; d += step) {
      ctx.moveTo(left + d, top + size);
      ctx.lineTo(left + d + size, top);
    }
    ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = EDGE;
    ctx.lineWidth = px;
    ctx.strokeRect(left + px / 2, top + px / 2, size - px, size - px);
  }
  ctx.restore();
}
