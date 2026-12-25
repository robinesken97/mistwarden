// Added for Mistwarden on 2026-12-25.
// ============================================
// The marks of placing summoned creatures (map/useSummon.ts), in the Teleport
// card's shapes (drawTeleport.ts): the spell's range as a dashed accent ring
// round the caster, each chosen square as a dashed disc of the creature's
// size, green, or red with a tip that says what speaks against it, and the
// square the arrow keys stand on. Drawn on the DM's own screen alone.
// ============================================

import type { Token } from '@/types';
import type { Cell } from '@/utils/movementCost';
import { tokenCentre } from '@/utils/tokenCentre';
import { drawMapTip } from '../mapTip';
import { themeRgb } from '../themeRgb';
import type { SpotProblem } from '../useSummon';
import { viewportFrame, type Viewport } from './types';

export interface SummonOverlayState {
  caster: Pick<Token, 'position' | 'size'> | null;
  /** The spell's range in feet; no ring for a caster without a token. */
  rangeFt: number | null;
  spots: ReadonlyArray<{ at: Cell; problem: SpotProblem | null }>;
  size: { width: number; height: number };
  cursor: Cell | null;
  feetPerSquare: number;
}

const accent = (alpha?: number) => themeRgb('brand-ink', '186 175 230', alpha);
const green = (alpha?: number) => themeRgb('success-ink', '50 203 100', alpha);
const red = (alpha?: number) => themeRgb('danger-ink', '224 152 148', alpha);

export function drawSummon(ctx: CanvasRenderingContext2D, state: SummonOverlayState, viewport: Viewport): void {
  const { zoom, gridSize } = viewport;
  const frame = viewportFrame(viewport);
  const px = 1 / zoom;
  const tipText = Math.max(10, 13 * px);
  const radius = (Math.min(state.size.width, state.size.height) * gridSize * 0.9) / 2;
  const disc = (x: number, y: number, r: number, fill: string, stroke: string, dash: [number, number]) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.setLineDash(dash.map((d) => d * px));
    ctx.lineWidth = 2 * px;
    ctx.strokeStyle = stroke;
    ctx.stroke();
    ctx.setLineDash([]);
  };
  ctx.save();
  if (state.caster && state.rangeFt !== null) {
    const from = tokenCentre(state.caster, frame);
    const r = (state.rangeFt / (state.feetPerSquare || 5)) * gridSize;
    disc(from.x, from.y, r, accent(0.12), accent(), [6, 5]);
    drawMapTip(ctx, `${state.rangeFt} ft`, from.x + r, from.y, tipText, px, { tone: 'accent' });
  }
  for (const { at, problem } of state.spots) {
    const { x, y } = tokenCentre({ position: at, size: state.size }, frame);
    disc(x, y, radius, problem ? red(0.18) : green(0.18), problem ? red() : green(), [5, 4]);
  }
  // The tips over every disc, so that none is covered by its neighbour's.
  for (const { at, problem } of state.spots) {
    if (!problem) continue;
    const { x, y } = tokenCentre({ position: at, size: state.size }, frame);
    drawMapTip(ctx, problem, x, y - radius - 18 * px, tipText, px, { tone: 'danger', icon: 'cross' });
  }
  if (state.cursor) {
    const { x, y } = tokenCentre({ position: state.cursor, size: state.size }, frame);
    disc(x, y, radius, accent(0.12), accent(), [2, 3]);
  }
  ctx.restore();
}
