// Added for Mistwarden on 2026-12-14 (p08 move-tele).
// ============================================
// The Teleport card's marks on the map (approved move-tele mock cards 8 to
// 10): the spell's range as a dashed accent ring round the token with a "30
// ft" tip on its right, and once a destination is picked a dashed sight line
// from the token to it and a ghost of the token there, green where it is seen
// and in range, red where a wall blocks it or it is out of range, with a tip
// that says which ("Line of sight", "No line of sight", "Out of range").
// What the server's preview said (useTeleport); nothing is worked out here.
// ============================================

import type { Token } from '@/types';
import type { TeleportCheck } from '@/types/movement';
import type { Cell } from '@/utils/movementCost';
import { tokenCentre } from '@/utils/tokenCentre';
import { drawMapTip } from '../mapTip';
import { viewportFrame, type Viewport } from './types';

export interface TeleportOverlayState {
  token: Pick<Token, 'position' | 'size'>;
  /** The spell's range in feet; no ring while it is not known. */
  rangeFt: number | null;
  dest: Cell | null;
  check: TeleportCheck | null;
  feetPerSquare: number;
}

// The default theme's accent, success and danger, as mapTip.ts writes them out.
const ACCENT = 'rgb(169, 155, 224)';
const GREEN = 'rgb(50, 203, 100)';
const RED = 'rgb(224, 152, 148)';

export function drawTeleport(ctx: CanvasRenderingContext2D, state: TeleportOverlayState, viewport: Viewport): void {
  const { zoom, gridSize } = viewport;
  const frame = viewportFrame(viewport);
  const px = 1 / zoom;
  const from = tokenCentre(state.token, frame);
  const tipText = Math.max(10, 13 * px);
  ctx.save();
  if (state.rangeFt !== null && state.rangeFt > 0) {
    const r = (state.rangeFt / (state.feetPerSquare || 5)) * gridSize;
    ctx.beginPath();
    ctx.arc(from.x, from.y, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(169, 155, 224, 0.12)';
    ctx.fill();
    ctx.setLineDash([6 * px, 5 * px]);
    ctx.lineWidth = 2 * px;
    ctx.strokeStyle = ACCENT;
    ctx.stroke();
    ctx.setLineDash([]);
    drawMapTip(ctx, `${state.rangeFt} ft`, from.x + r, from.y, tipText, px, { tone: 'accent' });
  }
  if (state.dest) {
    const to = tokenCentre({ ...state.token, position: state.dest }, frame);
    const ok = !!state.check && state.check.inRange && state.check.lineOfSight;
    const colour = ok ? GREEN : RED;
    // The sight line, dashed, from the token's edge to the ghost's.
    ctx.setLineDash([gridSize * 0.16, gridSize * 0.12]);
    ctx.lineWidth = Math.max(2 * px, gridSize * 0.08);
    ctx.strokeStyle = colour;
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    // The ghost: the token's footprint as a dashed disc.
    const ghost = (Math.min(state.token.size?.width ?? 1, state.token.size?.height ?? 1) * gridSize * 0.9) / 2;
    ctx.setLineDash([5 * px, 4 * px]);
    ctx.lineWidth = 2 * px;
    ctx.beginPath();
    ctx.arc(to.x, to.y, ghost, 0, Math.PI * 2);
    ctx.fillStyle = ok ? 'rgba(50, 203, 100, 0.18)' : 'rgba(224, 152, 148, 0.18)';
    ctx.fill();
    ctx.stroke();
    ctx.setLineDash([]);
    if (state.check) {
      const text = !state.check.inRange ? 'Out of range' : state.check.lineOfSight ? 'Line of sight' : 'No line of sight';
      drawMapTip(ctx, text, to.x, to.y - ghost - 6 * px - 12 * px, tipText, px, { tone: ok ? 'ok' : 'danger', icon: ok ? 'check' : 'cross' });
    }
  }
  ctx.restore();
}
