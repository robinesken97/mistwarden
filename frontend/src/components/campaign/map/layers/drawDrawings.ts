// ============================================
// Drawing layer: what the GM and the players draw on a map (pen strokes,
// lines, arrows, rectangles, ellipses, polygons and text labels), and the
// previews of strokes on their way and of the laser pointer.
//
// The markup layer is the topmost of the map, on the overlay: over the
// tokens, a player's fog and the lit map's darkness, so a table can plan
// over ground it cannot see. The strokes on their way are drawn over it,
// and the laser pointer and the pings over them, since pointing is a signal.
// The ground layer, under the grid, is kept for a GM's map art.
//
// A drawing for the GM alone is drawn, dashed and faded, in the GM's own
// view, and in no other: Player Preview shows what a player is sent, which
// never holds one.
//
// Pure: no React. The traced outline of each drawing is kept in a cache the
// caller holds, by the drawing object, so a pan or a zoom strokes the same
// paths again; a changed drawing is a new object and is traced again. The
// markup layer's pixels are kept there too (drawMarkupLayer), since the
// overlay repaints far more often than they change. Save as picture (a
// later release) calls this with a viewport and a cache of its own.
// ============================================

import type { Viewport } from './types';
import { drawLabelPlate, platePadX } from '../namePlates';
import { releaseCanvas } from '../paint/blankPicture';
import { hexToRgba } from '../paint/pixelColour';
import { ensureReadable, type Rgb } from '@/utils/color';
import type { Drawing } from '@/types/drawings';
import { DRAWING_LIMITS } from '@/constants/drawingLimits';
import {
  arrowHead, boxesMeet, drawingBounds, labelBox, labelFontSize, labelMeasureEpoch, measuredLabelWidth, rememberLabelWidth, rotationCentre,
  type Box, type DrawingShape,
} from '../drawingGeometry';

/** A filled shape's fill shows the map through it. */
const FILL_ALPHA = 0.3;
/** A drawing for the GM alone, in the GM's own view. */
const GM_ONLY_ALPHA = 0.6;
const LABEL_FONT = "600 SIZEpx 'Inter', system-ui, sans-serif";
/**
 * The laser pointer's head, a dot whose radius is this share of a grid cell,
 * so it is drawn on the map and grows as one zooms in: about a third of a
 * square across, big enough to find, smaller than any token it points at.
 */
const LASER_HEAD_CELLS = 0.15;
/** Zoomed far out, the head is never under this radius on screen, so it stays findable. */
const LASER_MIN_HEAD_PX = 3;
/** The glow around the head and the tail, as wide as the core times this, and as strong. */
const LASER_GLOW_SCALE = 2;
const LASER_GLOW_ALPHA = 0.35;
/**
 * The laser's tail is the points of its last LASER_TAIL_MS, so a fast drag
 * leaves a long one and a slow drag a short one; on the release it runs into
 * the head as its points age.
 */
export const LASER_TAIL_MS = 150;
/** Let go, the head stays as a dot this long, then fades out over LASER_FADE_MS. */
export const LASER_HOLD_MS = 1000;
export const LASER_FADE_MS = 250;
/**
 * The steps a laser's tail narrows and fades in toward its end: a pass
 * strokes this many paths at most, however many points.
 */
const LASER_BANDS = 8;
/** A stroke on its way stays whole this long after its last frame, then fades out by its time. */
const PREVIEW_FADE_MS = 1000;

/** What a path is traced into: a Path2D, or the context itself where there is no Path2D. */
type PathSink = Pick<CanvasPath, 'moveTo' | 'lineTo' | 'closePath' | 'rect' | 'ellipse'>;

/**
 * A drawing's outline, traced once: what is stroked, and what is filled
 * (null where there is no Path2D, as in jsdom, and the outline is traced
 * into the context each time), and the box it covers, a label's by its
 * measured width.
 */
interface Traced {
  stroke: Path2D | null;
  /** An arrow's head; a closed shape's fill is its stroke path. */
  head: Path2D | null;
  bounds: Box;
  /** For a label, the measure it was boxed by (labelMeasureEpoch). */
  measure: number;
}

/** The markup layer's pixels (drawMarkupLayer), and what they were drawn for. */
interface KeptMarkup {
  canvas: HTMLCanvasElement;
  key: unknown[];
}

/** Each drawing's traced outline, by the drawing object, and the markup layer's pixels. */
export interface DrawingCache {
  traced: WeakMap<Drawing, Traced>;
  markup: KeptMarkup | null;
}

export function createDrawingCache(): DrawingCache {
  return { traced: new WeakMap(), markup: null };
}

export interface DrawingsDrawState {
  /** In drawing order (drawingOrder). */
  drawings: readonly Drawing[];
  layer: 'MARKUP' | 'GROUND';
  /** The GM's own view: drawings for the GM alone are drawn, marked. Anywhere else they are left out. */
  showGmOnly: boolean;
  /** The part of the map on screen, in map pixels; drawings wholly outside it are skipped. Omitted: all are drawn. */
  visible?: Box | null;
  cache?: DrawingCache;
}

const KNOWN_KINDS = new Set(['pen', 'line', 'arrow', 'rect', 'ellipse', 'polygon', 'text']);
const CLOSED_KINDS = new Set(['rect', 'ellipse', 'polygon']);

/** Trace a shape's outline (an arrow's shaft) into `sink`. */
function traceOutline(sink: PathSink, shape: DrawingShape): void {
  const pts = shape.points;
  const first = pts[0];
  if (!first) return;
  switch (shape.kind) {
    case 'pen':
    case 'line':
    case 'polygon': {
      sink.moveTo(first[0], first[1]);
      for (let i = 1; i < pts.length; i++) sink.lineTo(pts[i][0], pts[i][1]);
      if (shape.kind === 'polygon') sink.closePath();
      return;
    }
    case 'arrow': {
      const head = arrowHead(shape);
      const end = head?.shaftEnd ?? { x: pts[1]?.[0] ?? first[0], y: pts[1]?.[1] ?? first[1] };
      sink.moveTo(first[0], first[1]);
      sink.lineTo(end.x, end.y);
      return;
    }
    case 'rect': {
      const second = pts[1] ?? first;
      sink.rect(Math.min(first[0], second[0]), Math.min(first[1], second[1]), Math.abs(second[0] - first[0]), Math.abs(second[1] - first[1]));
      return;
    }
    case 'ellipse': {
      const second = pts[1] ?? first;
      sink.ellipse((first[0] + second[0]) / 2, (first[1] + second[1]) / 2, Math.abs(second[0] - first[0]) / 2, Math.abs(second[1] - first[1]) / 2, 0, 0, Math.PI * 2);
      return;
    }
  }
}

/** Trace an arrow's head into `sink`; false for an arrow of no length. */
function traceHead(sink: PathSink, shape: DrawingShape): boolean {
  const head = arrowHead(shape);
  if (!head) return false;
  sink.moveTo(head.tip.x, head.tip.y);
  sink.lineTo(head.left.x, head.left.y);
  sink.lineTo(head.right.x, head.right.y);
  sink.closePath();
  return true;
}

/** The font a label's letters are written in. */
function labelFont(width: number): string {
  return LABEL_FONT.replace('SIZE', String(labelFontSize(width)));
}

/**
 * A drawing's outline from the cache, traced into new paths the first
 * time; a label measured the first time, in its font, and again once a
 * font has loaded.
 */
function tracedFor(ctx: CanvasRenderingContext2D, d: Drawing, cache: DrawingCache | undefined): Traced {
  const cached = cache?.traced.get(d);
  if (cached && (d.kind !== 'text' || cached.measure === labelMeasureEpoch())) return cached;
  let stroke: Path2D | null = null;
  let head: Path2D | null = null;
  if (d.kind === 'text') {
    if (measuredLabelWidth(d) === undefined) {
      ctx.save();
      ctx.font = labelFont(d.width);
      rememberLabelWidth(d, ctx.measureText(d.text ?? '').width);
      ctx.restore();
    }
  } else if (typeof Path2D !== 'undefined') {
    stroke = new Path2D();
    traceOutline(stroke, d);
    if (d.kind === 'arrow') {
      head = new Path2D();
      if (!traceHead(head, d)) head = null;
    }
  }
  const traced = { stroke, head, bounds: drawingBounds(d), measure: labelMeasureEpoch() };
  cache?.traced.set(d, traced);
  return traced;
}

/** How a stroke is drawn: its colour, width and look. */
interface Look {
  color: string;
  width: number;
  /** For the GM alone, in the GM's view: dashed and faded. */
  gmOnly: boolean;
  /** 0 to 1, over whatever the context's alpha already is. */
  alpha: number;
}

function strokeStyleFor(ctx: CanvasRenderingContext2D, look: Look): void {
  ctx.strokeStyle = look.color;
  ctx.fillStyle = look.color;
  ctx.lineWidth = look.width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.globalAlpha = look.alpha * (look.gmOnly ? GM_ONLY_ALPHA : 1);
  ctx.setLineDash(look.gmOnly ? [Math.max(6, look.width * 2), Math.max(4, look.width * 1.5)] : []);
}

/** Draw one shape (not a label) in its look: stroked, an arrow's head and a closed shape's fill filled. */
function drawShape(ctx: CanvasRenderingContext2D, shape: DrawingShape, fillColor: string | null, look: Look, traced: Traced | null): void {
  strokeStyleFor(ctx, look);
  const closed = CLOSED_KINDS.has(shape.kind);
  if (traced?.stroke) {
    if (closed && fillColor) {
      const alpha = ctx.globalAlpha;
      ctx.fillStyle = fillColor;
      ctx.globalAlpha = alpha * FILL_ALPHA;
      ctx.fill(traced.stroke);
      ctx.globalAlpha = alpha;
    }
    ctx.stroke(traced.stroke);
    if (traced.head) {
      ctx.fillStyle = look.color;
      ctx.fill(traced.head);
    }
    return;
  }
  ctx.beginPath();
  traceOutline(ctx, shape);
  if (closed && fillColor) {
    const alpha = ctx.globalAlpha;
    ctx.fillStyle = fillColor;
    ctx.globalAlpha = alpha * FILL_ALPHA;
    ctx.fill();
    ctx.globalAlpha = alpha;
  }
  ctx.stroke();
  if (shape.kind === 'arrow') {
    ctx.beginPath();
    if (traceHead(ctx, shape)) {
      ctx.setLineDash([]);
      ctx.fillStyle = look.color;
      ctx.fill();
    }
  }
}

/** The label plate's fill (namePlates.ts), as a colour to measure against. */
const PLATE_GROUND: Rgb = [35, 33, 38];

/** A drawing's colour as the plate's ink: its own, lightened where it is too dark to read there. */
function labelInk(color: string): string | undefined {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return undefined;
  const [r, g, b] = hexToRgba(color);
  const lit = ensureReadable([r, g, b], PLATE_GROUND);
  return lit[0] === r && lit[1] === g && lit[2] === b ? color : `rgb(${lit.map(Math.round).join(', ')})`;
}

/**
 * Write a label from its point, its top-left corner, on the map's label
 * plate (namePlates.ts), so it reads over any map, in its colour (labelInk).
 * It is clipped to its own lines, so marks stacked on its letters paint no
 * further.
 */
function drawLabel(ctx: CanvasRenderingContext2D, d: Drawing, gmOnly: boolean, unit: number): void {
  const [x, y] = d.points[0] ?? [0, 0];
  const size = labelFontSize(d.width);
  const text = d.text ?? '';
  ctx.globalAlpha = gmOnly ? GM_ONLY_ALPHA : 1;
  ctx.setLineDash([]);
  // As wide as it was measured, once, as it was first drawn.
  const textWidth = labelBox(d).maxX - x - platePadX(size);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x - size, y - size * 0.5, textWidth + size * 2, size * 2);
  ctx.clip();
  // The plate pads its text by three quarters of its size, so the letters start at the label's point.
  drawLabelPlate(ctx, text, x - platePadX(size), y + size / 2, size, unit, { align: 'left', ink: labelInk(d.color) });
  ctx.restore();
  if (gmOnly) {
    ctx.strokeStyle = d.color;
    ctx.lineWidth = Math.max(1, size / 12);
    ctx.setLineDash([size / 3, size / 4]);
    ctx.strokeRect(x - size * 0.15, y - size * 0.1, textWidth + size * 0.3, size * 1.35);
  }
}

/**
 * Draw one layer's drawings, in the order given. Drawings of a kind this
 * release does not know are left out, so nothing is drawn as what it is not.
 */
export function drawDrawings(ctx: CanvasRenderingContext2D, state: DrawingsDrawState, viewport: Viewport): void {
  for (const d of state.drawings) {
    if (d.layer !== state.layer || !KNOWN_KINDS.has(d.kind)) continue;
    const gmOnly = d.audience === 'GM';
    if (gmOnly && !state.showGmOnly) continue;
    const traced = tracedFor(ctx, d, state.cache);
    if (state.visible && !boxesMeet(traced.bounds, state.visible)) continue;

    ctx.save();
    if (d.rotation) {
      const centre = rotationCentre(d);
      ctx.translate(centre.x, centre.y);
      ctx.rotate((d.rotation * Math.PI) / 180);
      ctx.translate(-centre.x, -centre.y);
    }
    if (d.kind === 'text') drawLabel(ctx, d, gmOnly, 1 / viewport.zoom);
    else drawShape(ctx, d, d.fillColor, { color: d.color, width: d.width, gmOnly, alpha: 1 }, traced);
    ctx.restore();
  }
}

export interface MarkupDrawState extends Omit<DrawingsDrawState, 'layer' | 'cache'> {
  cache: DrawingCache;
}

/**
 * Draw the markup layer onto `ctx`, set to the viewport, from pixels kept
 * in the cache. They are drawn again only when the drawings, whose view it
 * is, the view, the canvas's size or the labels' measures change, and
 * copied on at every other repaint, so a repaint of the overlay for a ping,
 * the laser, a stroke on its way or a token moving strokes none of them.
 * Where no canvas can be made for them they are drawn straight on.
 */
export function drawMarkupLayer(ctx: CanvasRenderingContext2D, state: MarkupDrawState, viewport: Viewport): void {
  if (!state.drawings.some((d) => d.layer === 'MARKUP')) {
    // With the last drawing gone its canvas is let go of: it is as large as the view.
    if (state.cache.markup) releaseCanvas(state.cache.markup.canvas);
    state.cache.markup = null;
    return;
  }
  const target: HTMLCanvasElement | undefined = ctx.canvas;
  const canvas = state.cache.markup?.canvas ?? target?.ownerDocument.createElement('canvas');
  const off = canvas?.getContext('2d');
  if (!target || !canvas || !off) {
    drawDrawings(ctx, { ...state, layer: 'MARKUP' }, viewport);
    return;
  }
  const at = ctx.getTransform();
  const seen = state.visible;
  const key = [
    state.drawings, state.showGmOnly, viewport.zoom, viewport.panOffset.x, viewport.panOffset.y, target.width, target.height,
    at.a, at.b, at.c, at.d, at.e, at.f, seen?.minX, seen?.minY, seen?.maxX, seen?.maxY, labelMeasureEpoch(),
  ];
  const kept = state.cache.markup;
  if (!kept || kept.key.some((k, i) => k !== key[i])) {
    // A canvas's size set, even to what it was, clears it and its state.
    if (canvas.width !== target.width) canvas.width = target.width;
    if (canvas.height !== target.height) canvas.height = target.height;
    off.setTransform(1, 0, 0, 1, 0, 0);
    off.clearRect(0, 0, canvas.width, canvas.height);
    off.setTransform(at);
    drawDrawings(off, { ...state, layer: 'MARKUP' }, viewport);
    state.cache.markup = { canvas, key };
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(canvas, 0, 0);
  ctx.restore();
}

// ── Strokes on their way, and the laser pointer ──────────────────────────────

/** A stroke someone else is drawing, or their laser pointer, as their frames have brought it. */
export interface ActivePreview {
  /** The sender's id and the stroke's previewId. */
  key: string;
  kind: string;
  color: string;
  width: number;
  audience: 'ALL' | 'GM';
  laser: boolean;
  points: Array<[number, number]>;
  /** When each point arrived, for the laser's tail, which keeps the points of its last LASER_TAIL_MS. */
  times: number[];
  /** When its last frame arrived. */
  lastAt: number;
  /** When a laser was let go: its head stays as a dot, then fades. */
  releasedAt?: number;
}

export interface PreviewDrawState {
  previews: readonly ActivePreview[];
  now: number;
  reducedMotion: boolean;
  /** As for drawings: the GM's own view. */
  showGmOnly: boolean;
  /** The laser pointer's pass, over a player's fog; otherwise the strokes', under it. */
  laser: boolean;
}

/**
 * How much of a stroke on its way shows, `now`, after its last frame at
 * `lastAt`: whole while its frames keep coming (a sender holding still sends
 * one a second), then fading over its last second, and gone
 * DRAWING_LIMITS.previewTtlMs after its last frame. Under reduced motion it
 * shows whole until then.
 */
export function previewOpacity(lastAt: number, now: number, reducedMotion: boolean): number {
  const age = now - lastAt;
  const ttl = DRAWING_LIMITS.previewTtlMs;
  if (age >= ttl) return 0;
  if (reducedMotion || age <= ttl - PREVIEW_FADE_MS) return 1;
  return (ttl - age) / PREVIEW_FADE_MS;
}

/**
 * How much of a laser's head shows, `now`: whole while it is pointed, and
 * after the release for LASER_HOLD_MS, then fading out over LASER_FADE_MS.
 * A laser whose end frame never came (its page closed) is let go so that it
 * is gone DRAWING_LIMITS.previewTtlMs after its last frame; a pointer held
 * still sends one a second. Under reduced motion it shows whole until then.
 */
export function laserHeadOpacity(p: Pick<ActivePreview, 'lastAt' | 'releasedAt'>, now: number, reducedMotion: boolean): number {
  const from = p.releasedAt ?? p.lastAt + DRAWING_LIMITS.previewTtlMs - LASER_HOLD_MS - LASER_FADE_MS;
  const age = now - from;
  if (age >= LASER_HOLD_MS + LASER_FADE_MS) return 0;
  if (reducedMotion || age <= LASER_HOLD_MS) return 1;
  return 1 - (age - LASER_HOLD_MS) / LASER_FADE_MS;
}

/**
 * Where a laser's tail starts, `now`, by its points' `times`: the last point
 * older than LASER_TAIL_MS, where the tail runs out, or the head itself
 * when even it is that old. The points before it are done with.
 */
export function laserTailStart(times: readonly number[], now: number): number {
  const head = times.length - 1;
  if (head <= 0 || now - times[head] >= LASER_TAIL_MS) return Math.max(0, head);
  let i = head;
  while (i > 0 && now - times[i - 1] < LASER_TAIL_MS) i -= 1;
  return Math.max(0, i - 1);
}

function drawLaser(ctx: CanvasRenderingContext2D, p: ActivePreview, now: number, reducedMotion: boolean, viewport: Viewport): void {
  const n = p.points.length;
  const headAlpha = n > 0 ? laserHeadOpacity(p, now, reducedMotion) : 0;
  if (headAlpha <= 0) return;
  const r = Math.max(viewport.gridSize * LASER_HEAD_CELLS, LASER_MIN_HEAD_PX / viewport.zoom);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.setLineDash([]);
  ctx.strokeStyle = p.color;
  ctx.fillStyle = p.color;
  const start = laserTailStart(p.times, now);
  const segments = n - 1 - start;
  // Under reduced motion the laser is its dot alone, no tail.
  if (segments > 0 && !reducedMotion) {
    // The tail's end, where its oldest segment crosses LASER_TAIL_MS.
    const [x0, y0] = p.points[start];
    const [x1, y1] = p.points[start + 1];
    const t0 = p.times[start] ?? now;
    const t1 = p.times[start + 1] ?? now;
    const cut = t1 > t0 ? Math.min(1, Math.max(0, (now - LASER_TAIL_MS - t0) / (t1 - t0))) : 0;
    const endX = x0 + (x1 - x0) * cut;
    const endY = y0 + (y1 - y0) * cut;
    for (const [scale, fade] of [[LASER_GLOW_SCALE, LASER_GLOW_ALPHA], [1, 1]] as const) {
      // Each band a run of the tail's segments, narrower and fainter toward its end.
      for (let band = 0; band < LASER_BANDS; band++) {
        const first = Math.ceil((band * segments) / LASER_BANDS);
        const last = Math.ceil(((band + 1) * segments) / LASER_BANDS) - 1;
        if (last < first) continue;
        const strength = (last + 1) / segments;
        ctx.globalAlpha = strength * fade;
        ctx.lineWidth = 2 * r * scale * strength;
        ctx.beginPath();
        if (first === 0) ctx.moveTo(endX, endY);
        else ctx.moveTo(p.points[start + first][0], p.points[start + first][1]);
        for (let k = first; k <= last; k++) ctx.lineTo(p.points[start + k + 1][0], p.points[start + k + 1][1]);
        ctx.stroke();
      }
    }
  }
  const [hx, hy] = p.points[n - 1];
  for (const [scale, fade] of [[LASER_GLOW_SCALE, LASER_GLOW_ALPHA], [1, 1]] as const) {
    ctx.globalAlpha = headAlpha * fade;
    ctx.beginPath();
    ctx.arc(hx, hy, r * scale, 0, Math.PI * 2);
    ctx.fill();
  }
}

/** Draw the strokes on their way, or the laser pointers, as each fades by its age. */
export function drawDrawingPreviews(ctx: CanvasRenderingContext2D, state: PreviewDrawState, viewport: Viewport): void {
  for (const p of state.previews) {
    if (p.laser !== state.laser) continue;
    const gmOnly = p.audience === 'GM';
    if (gmOnly && !state.showGmOnly) continue;
    ctx.save();
    if (p.laser) {
      drawLaser(ctx, p, state.now, state.reducedMotion, viewport);
    } else if (KNOWN_KINDS.has(p.kind) && p.kind !== 'text' && p.points.length > 0) {
      const alpha = previewOpacity(p.lastAt, state.now, state.reducedMotion);
      if (alpha > 0) drawShape(ctx, p, null, { color: p.color, width: p.width, gmOnly, alpha }, null);
    }
    ctx.restore();
  }
}
