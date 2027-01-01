// Added for Mistwarden on 2027-01-01.
// ============================================
// A journey on a travel map, on the ground under the tokens: the trail the party has walked, a dotted line everyone sees, and,
// for the DM alone, the route ahead: a solid line by road, dashed through difficult terrain, a dot where each day ends and a
// ring at its end with the miles on a tip.
// ============================================

import { cellCentre } from '@/utils/tokenCentre';
import type { RoutePoint } from '@/utils/travelRoute';
import { drawMapTip } from '../mapTip';
import { mapRgb } from '../themeRgb';
import { viewportFrame, type Viewport } from './types';

export interface TravelOverlayState {
  trail: readonly { x: number; y: number }[];
  /** The DM's route, cell by cell from where the party stands. */
  route?: readonly RoutePoint[];
  /** The cells of `route` where a day ends, its end last. */
  days?: readonly number[];
  tip?: string;
}

export function drawTravel(ctx: CanvasRenderingContext2D, { trail, route = [], days = [] }: TravelOverlayState, viewport: Viewport): void {
  const frame = viewportFrame(viewport);
  const px = 1 / viewport.zoom;
  const at = (cell: { x: number; y: number }) => cellCentre(cell, frame);
  const accent = mapRgb('accent-ink', '186 175 230');
  const dark = 'rgba(10, 10, 9, 0.72)';
  /** One stretch, with a dark edge under it: it must stand out from a light road and a dark wood alike. */
  const stretch = (cells: readonly { x: number; y: number }[], colour: string, width: number, dash: number[]) => {
    if (cells.length < 2) return;
    ctx.beginPath();
    // Bent at the cells, straight between their middles: a road, not a saw.
    cells.forEach((cell, i) => {
      const p = at(cell);
      const next = cells[i + 1];
      if (i === 0) ctx.moveTo(p.x, p.y);
      else if (next) { const q = at(next); ctx.quadraticCurveTo(p.x, p.y, (p.x + q.x) / 2, (p.y + q.y) / 2); } else ctx.lineTo(p.x, p.y);
    });
    for (const [line, style] of [[width + 3, dark], [width, colour]] as const) {
      ctx.setLineDash(dash.map((d) => d * px));
      ctx.lineWidth = line * px;
      ctx.strokeStyle = style;
      ctx.stroke();
    }
    ctx.setLineDash([]);
  };
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  stretch(trail, 'rgb(236, 235, 232)', 3, [0.1, 8]);
  for (let from = 0; from < route.length - 1;) {
    const hard = !!route[from + 1]!.hard;
    let to = from + 1;
    while (to < route.length - 1 && !!route[to + 1]!.hard === hard) to++;
    stretch(route.slice(from, to + 1), accent, 4, hard ? [7, 9] : []);
    from = to;
  }
  days.forEach((index, i) => {
    const cell = route[index];
    if (!cell) return;
    const last = i === days.length - 1;
    const p = at(cell);
    ctx.beginPath();
    ctx.arc(p.x, p.y, (last ? 7 : 5) * px, 0, Math.PI * 2);
    ctx.fillStyle = last ? dark : accent;
    ctx.fill();
    ctx.lineWidth = (last ? 3 : 2) * px;
    ctx.strokeStyle = last ? accent : dark;
    ctx.stroke();
  });
  ctx.restore();
}

/** What the way has come to while it is drawn: over the finger at its end, and over the tokens' names. */
export function drawTravelTip(ctx: CanvasRenderingContext2D, { route = [], tip }: TravelOverlayState, viewport: Viewport): void {
  if (!tip || route.length < 2) return;
  const px = 1 / viewport.zoom;
  const end = cellCentre(route[route.length - 1]!, viewportFrame(viewport));
  drawMapTip(ctx, tip, end.x, end.y - 52 * px, 13 * px, px, { tone: 'accent' });
}
