// Added for Mistwarden on 2027-01-01.
// ============================================
// A journey on a travel map, on the ground under the tokens: the trail the party has walked, a dotted line everyone sees, and,
// for the DM alone, the route ahead: a solid line by road, dashed through difficult terrain, a dot where each day ends and a
// ring at its end with the miles on a tip.
// ============================================

import { datePartsOf, MONTHS } from '@/utils/calendar';
import { cellCentre, type GridFrame } from '@/utils/tokenCentre';
import { routeSteps, wayPoints, type PartyAside, type RoutePoint } from '@/utils/travelRoute';
import { drawMapTip, mapTipBox, mapTipFont } from '../mapTip';
import { clearest, coveredBy, type MapBox } from '../namePlates';
import { drawStateGlyph } from '../stateBadges';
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
  /** Where they slept (nightMarks), and the one pointed at, which says its date. */
  nights?: readonly NightMark[];
  night?: NightMark | null;
}

/** A night on the trail. `beside`: half the width of a place on its cell (map units), which the moon stands at the corner of. */
export interface NightMark { x: number; y: number; beside: number; day?: number }
/** The moon's disc, px on screen. */
const MOON_R = 10;

export function nightMarks(nights: ReadonlyArray<{ x: number; y: number; day?: number }>, tokens: ReadonlyArray<{ party?: boolean; position: { x: number; y: number }; size: { width: number } }>, frame: GridFrame): NightMark[] {
  return nights.map((night) => {
    const place = tokens.find((t) => !t.party && t.position.x === night.x && t.position.y === night.y);
    return { ...cellCentre(night, frame), beside: place ? (place.size.width * frame.gridSize) / 2 : 0, ...(night.day !== undefined && { day: night.day }) };
  });
}
/** Where the moon of a night is drawn at this zoom: on the trail, or at the upper right of the place they slept at. */
export function moonAt({ x, y, beside }: NightMark, zoom: number): { x: number; y: number; r: number } {
  const r = MOON_R / zoom, off = beside > 0 ? (beside + r) * Math.SQRT1_2 : 0;
  return { x: x + off, y: y - off, r };
}
/** "Night of 12 Mar", or "Night" in a campaign without a calendar. */
export function nightWords(day?: number): string {
  if (day === undefined) return 'Night';
  const { month, date } = datePartsOf(day);
  return `Night of ${date} ${MONTHS[month - 1]![0].slice(0, 3)}`;
}

export function drawTravel(ctx: CanvasRenderingContext2D, { trail, route = [], days = [], aside, nights = [] }: TravelOverlayState, viewport: Viewport): void {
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
  for (const night of nights) {
    const { x, y, r } = moonAt(night, viewport.zoom);
    dot(ctx, { x, y }, r, px, mapRgb('bg-base', '9 9 8'), 'rgba(236, 235, 232, 0.5)');
    drawStateGlyph(ctx, 'moon', x, y, 14 * px, 'rgb(236, 235, 232)', 1.5 * px);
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

/** The ring at the route's end, out to its outer edge: in a list, empty without a route. */
export function travelRingAt(state: TravelOverlayState | null, viewport: Viewport): Array<{ x: number; y: number; r: number }> {
  const end = state?.route && state.route.length > 1 ? state.route[state.route.length - 1]! : null;
  return end ? [{ ...cellCentre(end, viewportFrame(viewport)), r: Math.max(state!.goal ?? 0, 7 / viewport.zoom) + 1.5 / viewport.zoom }] : [];
}

/**
 * Over the tokens: the ring at the route's end, which a hidden place would dim, and while it is drawn what the way has come to, clear of the finger, the
 * way and every name; and the date of the night pointed at.
 */
export function drawTravelTip(ctx: CanvasRenderingContext2D, { trail, route = [], goal = 0, tip, night }: TravelOverlayState, viewport: Viewport, plates: readonly MapBox[] = []): void {
  const px = 1 / viewport.zoom;
  if (night) {
    const moon = moonAt(night, viewport.zoom);
    drawMapTip(ctx, nightWords(night.day), moon.x, moon.y - moon.r - 20 * px, 13 * px, px);
  }
  if (route.length < 2) return;
  const frame = viewportFrame(viewport);
  const end = cellCentre(route[route.length - 1]!, frame);
  const accent = mapRgb('accent-ink', '186 175 230');
  const ring = Math.max(goal, 7 * px);
  if (goal > 0) dot(ctx, end, ring, 6 * px, null, DARK);
  dot(ctx, end, ring, 3 * px, goal > 0 ? null : DARK, accent);
  if (!tip) return;
  ctx.save();
  ctx.font = mapTipFont(13 * px);
  const { height, padX } = mapTipBox(13 * px, px);
  const half = ctx.measureText(tip).width / 2 + padX, air = 4 * px;
  ctx.restore();
  /** The lowest name first: clear of one it may meet the next above it. */
  const over = (x: number, from: number) => [...plates].sort((a, b) => b.y - a.y).reduce((y, plate) => {
    const meets = plate.x < x + half + air && plate.x + plate.w > x - half - air && plate.y < y + height / 2 + air && plate.y + plate.h > y - height / 2 - air;
    return meets ? plate.y - air - height / 2 : y;
  }, from);
  // Over the finger, else beside it, toward the middle of the map first.
  const side = (half + ring + 16 * px) * (end.x > (frame.width * frame.gridSize) / 2 ? -1 : 1);
  const lift = end.y - 52 * px;
  const ground = { way: [...wayPoints(trail, frame), ...wayPoints(route, frame)], round: [{ ...end, r: ring }] };
  const places = [[0, lift], [side, lift], [-side, lift], [side, end.y], [-side, end.y]].map(([x, y]) => ({ x: end.x + x!, y: over(end.x + x!, y!) }));
  const at = clearest(places, ({ x, y }) => coveredBy({ x: x - half, y: y - height / 2, w: 2 * half, h: height }, ground, 6 * px)) ?? places[0]!;
  drawMapTip(ctx, tip, at.x, at.y, 13 * px, px, { tone: 'accent' });
}
