// Added for Mistwarden on 2027-01-01.
// ============================================
// A journey on a travel map, on the ground under the tokens: the trail the party has walked, a dotted line everyone sees, and,
// for the DM alone, the route ahead: a solid line by road, dashed through difficult terrain, a dot where each day ends and a
// ring at its end with the miles on a tip.
// ============================================

import { cellCentre } from '@/utils/tokenCentre';
import { routeSteps, type PartyAside, type RoutePoint } from '@/utils/travelRoute';
import { drawMapTip, mapTipBox, mapTipFont } from '../mapTip';
import type { MapBox } from '../namePlates';
import { mapRgb } from '../themeRgb';
import { viewportFrame, type Viewport } from './types';

const DARK = 'rgba(10, 10, 9, 0.72)';

export interface TravelOverlayState {
  trail: readonly { x: number; y: number }[];
  /** The DM's route, cell by cell from where the party stands. */
  route?: readonly RoutePoint[];
  /** The cells of `route` where a day ends, its end last. */
  days?: readonly number[];
  /** The marker stands beside a place: the line of its way begins there, so nothing of it lies on the place. */
  aside?: PartyAside | null;
  /** Half the width of the place at the route's end, in map units: the ring goes round it. */
  goal?: number;
  tip?: string;
}

export function drawTravel(ctx: CanvasRenderingContext2D, { trail, route = [], days = [], aside }: TravelOverlayState, viewport: Viewport): void {
  const frame = viewportFrame(viewport);
  const px = 1 / viewport.zoom;
  const at = (cell: { x: number; y: number }) => cellCentre(cell, frame);
  const accent = mapRgb('accent-ink', '186 175 230');
  /** One stretch, with a dark edge under it: it must stand out from a light road and a dark wood alike. */
  const stretch = (points: readonly { x: number; y: number }[], colour: string, width: number, dash: number[]) => {
    if (points.length < 2) return;
    ctx.beginPath();
    // Bent at the cells, straight between their middles: a road, not a saw.
    points.forEach((p, i) => {
      const q = points[i + 1];
      if (i === 0) ctx.moveTo(p.x, p.y);
      else if (q) { ctx.quadraticCurveTo(p.x, p.y, (p.x + q.x) / 2, (p.y + q.y) / 2); } else ctx.lineTo(p.x, p.y);
    });
    for (const [line, style] of [[width + 3, DARK], [width, colour]] as const) {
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
  // A leg the DM moved them by hand is no way they walked: where two cells of the trail lie apart the dots end, and begin again there.
  const begin = trail.flatMap((cell, i) => (i === 0 || routeSteps(trail[i - 1]!, cell, frame) > 1 ? [i] : []));
  const beside = aside?.on === 'trail' ? trail.length - aside.from : trail.length;
  begin.forEach((from, i) => {
    const walked = trail.slice(from, Math.min(begin[i + 1] ?? trail.length, beside)).map(at);
    stretch(aside && beside < trail.length && i === begin.length - 1 ? [...walked, aside.at] : walked, 'rgb(236, 235, 232)', 3, [0.1, 8]);
  });
  const begins = aside?.on === 'route' ? aside.from - 1 : 0;
  const ahead = route.map((cell, i) => (i === begins && aside?.on === 'route' ? aside.at : at(cell)));
  for (let from = begins; from < route.length - 1;) {
    const hard = !!route[from + 1]!.hard;
    let to = from + 1;
    while (to < route.length - 1 && !!route[to + 1]!.hard === hard) to++;
    stretch(ahead.slice(from, to + 1), accent, 4, hard ? [7, 9] : []);
    from = to;
  }
  // The end has its ring over the tokens (drawTravelTip).
  for (const index of days.slice(0, -1)) {
    if (index > begins && route[index]) dot(ctx, at(route[index]), 5 * px, 2 * px, accent, DARK);
  }
  ctx.restore();
}

function dot(ctx: CanvasRenderingContext2D, p: { x: number; y: number }, r: number, line: number, fill: string | null, edge: string): void {
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  ctx.lineWidth = line;
  ctx.strokeStyle = edge;
  ctx.stroke();
}

/** Over the tokens: the ring at the route's end, which a hidden place would dim, and while it is drawn what the way has come to, clear of the finger and of every name. */
export function drawTravelTip(ctx: CanvasRenderingContext2D, { route = [], goal = 0, tip }: TravelOverlayState, viewport: Viewport, plates: readonly MapBox[] = []): void {
  if (route.length < 2) return;
  const px = 1 / viewport.zoom;
  const end = cellCentre(route[route.length - 1]!, viewportFrame(viewport));
  const accent = mapRgb('accent-ink', '186 175 230');
  if (goal > 0) dot(ctx, end, Math.max(goal, 7 * px), 6 * px, null, DARK);
  dot(ctx, end, Math.max(goal, 7 * px), 3 * px, goal > 0 ? null : DARK, accent);
  if (!tip) return;
  ctx.save();
  ctx.font = mapTipFont(13 * px);
  const { height, padX } = mapTipBox(13 * px, px);
  const half = ctx.measureText(tip).width / 2 + padX, air = 4 * px;
  ctx.restore();
  let y = end.y - 52 * px;
  // The lowest first: clear of one name it may meet the next above it.
  for (const plate of [...plates].sort((a, b) => b.y - a.y)) {
    const meets = plate.x < end.x + half + air && plate.x + plate.w > end.x - half - air && plate.y < y + height / 2 + air && plate.y + plate.h > y - height / 2 - air;
    if (meets) y = plate.y - air - height / 2;
  }
  drawMapTip(ctx, tip, end.x, y, 13 * px, px, { tone: 'accent' });
}
