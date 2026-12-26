// Added for Mistwarden on 2026-12-20.
// ============================================
// "Squares that are hit" (Display on this device › Show on map): the squares
// (hexes) an area counts, lit above its effect with ONE connected outline
// round all of them. The squares are utils/areaGeometry.ts hitCells, the same
// rule that decides who is in the area (areaCellSetting: the campaign's
// setting, an aura's own), so what lights is what counts. Drawing only.
//
// Cells are worked out once per area and per change of the area or the map's
// grid (a WeakMap on the area), not per frame: an animated map repaints about
// thirty times a second.
// ============================================

import type { MapArea } from '@/types/areas';
import { areaCellSetting, hitCells, type AreaFrame, type AreaHitSetting, type AreaOutline, type Pt } from '@/utils/areaGeometry';
import { cellCentre, isHexGrid, type GridFrame } from '@/utils/tokenCentre';
import { mapRgb } from '../themeRgb';
import { traceArea } from '../aoeGeometry';

/** One closed boundary of the lit squares, corners in map pixels. */
export type Loop = ReadonlyArray<readonly [number, number]>;

type Corner = [number, number];
interface Edge { a: Corner; ka: string; kb: string }

/** A cell's corners clockwise on the map (y down): a square's four, a hex's six (corner radius gridSize/√3, a point at the top on hexPointy). */
function corners(cell: Pt, frame: GridFrame): Corner[] {
  const c = cellCentre(cell, frame);
  const g = frame.gridSize;
  if (!isHexGrid(frame)) {
    const h = g / 2;
    return [[c.x - h, c.y - h], [c.x + h, c.y - h], [c.x + h, c.y + h], [c.x - h, c.y + h]];
  }
  const r = g / Math.sqrt(3);
  const turn = frame.gridType === 'hexFlat' ? 0 : -Math.PI / 2;
  return Array.from({ length: 6 }, (_, i): Corner => [c.x + r * Math.cos(turn + (i * Math.PI) / 3), c.y + r * Math.sin(turn + (i * Math.PI) / 3)]);
}

const vertex = (p: Corner): string => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`;

/**
 * The boundary of a set of cells as closed loops: every cell's edges, those two cells share dropped, the rest chained.
 * A hole inside runs the other way round, so a fill with the non-zero rule leaves it out.
 */
export function boundaryLoops(cells: readonly Pt[], frame: GridFrame): Loop[] {
  const open = new Map<string, Edge>();
  for (const cell of cells) {
    const pts = corners(cell, frame);
    pts.forEach((a, i) => {
      const ka = vertex(a);
      const kb = vertex(pts[(i + 1) % pts.length]);
      if (!open.delete(`${kb}>${ka}`)) open.set(`${ka}>${kb}`, { a, ka, kb });
    });
  }
  const starting = new Map<string, Edge[]>();
  for (const e of open.values()) starting.set(e.ka, [...(starting.get(e.ka) ?? []), e]);
  const used = new Set<Edge>();
  const loops: Loop[] = [];
  for (const first of open.values()) {
    if (used.has(first)) continue;
    const pts: Corner[] = [];
    let e: Edge | undefined = first;
    while (e && !used.has(e)) {
      used.add(e);
      pts.push(e.a);
      e = starting.get(e.kb)?.find((n) => !used.has(n));
    }
    // A straight run is one side, not one per square.
    loops.push(pts.filter((p, i) => {
      const a = pts[(i + pts.length - 1) % pts.length];
      const b = pts[(i + 1) % pts.length];
      return Math.abs((p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])) > 1e-6;
    }));
  }
  return loops;
}

/** A loop cut to the box from (0, 0) to (w, h) (Sutherland-Hodgman). */
function cutTo(loop: Loop, w: number, h: number): Loop {
  let pts = [...loop];
  for (const [axis, limit, side] of [[0, 0, 1], [0, w, -1], [1, 0, 1], [1, h, -1]] as const) {
    const inside = (p: Loop[number]) => (p[axis] - limit) * side >= 0;
    pts = pts.flatMap((b, i) => {
      const a = pts[(i + pts.length - 1) % pts.length];
      if (inside(a) === inside(b)) return inside(b) ? [b] : [];
      const k = (limit - a[axis]) / (b[axis] - a[axis]);
      const cross = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k] as const;
      return inside(b) ? [cross, b] : [cross];
    });
  }
  return pts;
}

/**
 * The loops to draw round what an outline hits. A hex the map's edge cuts is no square of the map (nobody
 * stands there, so hitCells leaves it out), but it is lit as far as the map goes, or it reads as missed.
 */
function litLoops(outline: AreaOutline, frame: AreaFrame, shape: string, setting: AreaHitSetting): Loop[] {
  if (!isHexGrid(frame)) return boundaryLoops(hitCells(outline, frame, shape, setting), frame);
  const w = frame.width * frame.gridSize, h = frame.height * frame.gridSize;
  const reaches = (cell: Pt) => corners(cell, frame).some(([x, y]) => x > 0.01 && x < w - 0.01 && y > 0.01 && y < h - 0.01);
  const loops = boundaryLoops(hitCells(outline, frame, shape, setting, reaches), frame).map((loop) => cutTo(loop, w, h));
  // A line's hexes zigzag across both of its edges: an outline there reads as a second one, so they are tinted alone.
  return shape === 'line' && isHexGrid(frame) ? Object.assign(loops, { bare: true }) : loops;
}

/** What the last few shapes lit, so a repaint of the same aim or the same move target (a new object each time) works nothing out again. */
const recent = new Map<string, Loop[]>();
const RECENT = 8;

/** The loops round the squares an outline hits, by the setting `hitCells` takes. Nothing where the map has no grid. */
export function hitLoops(outline: AreaOutline, frame: AreaFrame, shape: string, setting: AreaHitSetting): Loop[] {
  if (!(frame.gridSize > 0)) return [];
  const key = `${JSON.stringify(outline)}|${shape}|${setting}|${frameKey(frame)}`;
  const had = recent.get(key);
  if (had) return had;
  const loops = litLoops(outline, frame, shape, setting);
  recent.set(key, loops);
  if (recent.size > RECENT) recent.delete(recent.keys().next().value!);
  return loops;
}

const kept = new WeakMap<object, { key: string; loops: Loop[] }>();

/** What of the map's grid and the campaign's rule changes which squares an outline hits. */
const frameKey = (f: AreaFrame): string => `${f.gridSize}|${f.gridType}|${f.gridOffsetX}|${f.gridOffsetY}|${f.width}|${f.height}|${f.feetPerSquare}|${f.coneRule}|${f.areaHit}|${f.lineHit}`;

/** A number for each set of walls, new with every change of them. */
const wallSets = new WeakMap<object, number>();
let wallSetsSeen = 0;
function coverKey({ cover }: AreaFrame): number {
  if (!cover) return 0;
  if (!wallSets.has(cover)) wallSets.set(cover, ++wallSetsSeen);
  return wallSets.get(cover)!;
}

/** What changes an area's squares: its place, its size, the map's grid and the campaign's rule for who is hit. */
const keyOf = (a: MapArea, f: AreaFrame): string =>
  `${frameKey(f)}|${coverKey(f)}|${a.spellId}|${a.label}|${a.shape}|${a.anchorX}|${a.anchorY}|${a.angle}|${a.sizeFt}|${a.widthFt}|${a.exact}|${a.damageWhen}|${a.followTokenId}`;

/** The loops round an area's lit squares, kept until the area or the frame changes. `hit` is the outline that decides who is in (placedAreaPath's `hit`). */
export function areaHitLoops(area: MapArea, hit: AreaOutline, frame: AreaFrame): Loop[] {
  const key = keyOf(area, frame);
  const had = kept.get(area);
  if (had?.key === key) return had.loops;
  const loops = hitLoops(hit, frame, area.shape, areaCellSetting(area, frame));
  kept.set(area, { key, loops });
  return loops;
}

const parsed = new Map<string, readonly [number, number, number]>();
const rgbOf = (colour: string): readonly [number, number, number] => {
  let rgb = parsed.get(colour);
  if (!rgb) {
    const [r, g, b] = (colour.match(/[\d.]+/g) ?? ['255', '255', '255']).map(Number);
    rgb = [r, g, b];
    parsed.set(colour, rgb);
  }
  return rgb;
};
/** A style's colour mixed towards white by `k` (0 to 1), at alpha `a`. */
const lighten = (colour: string, k: number, a: number): string => `rgba(${rgbOf(colour).map((v) => Math.round(v + (255 - v) * k)).join(', ')}, ${a})`;
/** WCAG relative luminance of an sRGB colour (0 to 255 each). */
export const relLuminance = ([r, g, b]: readonly number[]): number => {
  const lin = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
};
/** The darkest a lit line may be on a light map: against a ground of luminance 0.72 (a parchment) that is 5.1 : 1, against white 7 : 1. */
const LINE_MAX_LUMINANCE = 0.1;
const darkened = new Map<string, readonly number[]>();
/** A style's colour scaled darker (same hue) until its luminance is at most LINE_MAX_LUMINANCE, starting from half the colour. */
export function darkLine(colour: string): readonly number[] {
  let rgb = darkened.get(colour);
  if (!rgb) {
    const base = rgbOf(colour);
    let k = 0.5;
    while (k > 0.05 && relLuminance(base.map((v) => v * k)) > LINE_MAX_LUMINANCE) k -= 0.02;
    rgb = base.map((v) => Math.round(v * k));
    darkened.set(colour, rgb);
  }
  return rgb;
}

/**
 * The lit squares, over the area's effect: an even tint of its colour and ONE outline round all of them, on a casing that parts it
 * from the ground. On a dark map the colour is lightened and the casing the palette's dark; on a light map (`light`, mapLuma.ts)
 * the colour is darkened and the casing white. Both hold on a near-black page too: the line itself is the light one there.
 * `edge`: the area's shape. On a light map its colour is drawn again just inside it, so where the two lines run together
 * the lit one lies outside and the element's colour still shows.
 */
export function drawHitLoops(ctx: CanvasRenderingContext2D, loops: readonly Loop[], stroke: string, zoom: number, light = false, edge?: AreaOutline): void {
  if (loops.length === 0) return;
  ctx.save();
  ctx.beginPath();
  for (const loop of loops) {
    loop.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.closePath();
  }
  ctx.setLineDash([]);
  ctx.lineJoin = 'round';
  ctx.fillStyle = light ? `rgba(${darkLine(stroke).join(', ')}, 0.3)` : lighten(stroke, 0.6, 0.26);
  ctx.fill('nonzero');
  if ((loops as { bare?: boolean }).bare) {
    ctx.restore();
    return;
  }
  ctx.strokeStyle = light ? 'rgba(255, 255, 255, 0.55)' : mapRgb('bg-base', '20 20 19', 0.6);
  ctx.lineWidth = 4.5 / zoom;
  ctx.stroke();
  ctx.strokeStyle = light ? `rgb(${darkLine(stroke).join(', ')})` : lighten(stroke, 0.7, 1);
  ctx.lineWidth = 2 / zoom;
  ctx.stroke();
  if (light && edge) {
    traceArea(ctx, edge);
    ctx.clip();
    ctx.strokeStyle = `rgb(${rgbOf(stroke).join(', ')})`;
    // Half of it is clipped away: 2 px on screen, inside the shape.
    ctx.lineWidth = 4 / zoom;
    ctx.stroke();
  }
  ctx.restore();
}
