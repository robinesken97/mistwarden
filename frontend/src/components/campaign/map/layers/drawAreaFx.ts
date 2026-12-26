// ============================================
// A spell area's effect, drawn in layers as the approved design has them:
// marks on the ground, a moving body of noise through the element's colour
// ramp, then particles and accents (embers, snow, bolts, the thunder's
// wave), all inside the template; the crisp edge is drawAreas.ts's.
//
// The overlay this is drawn on lies over the tokens, a player's fog and
// the darkness, so it only ever paints over: source-over and 'lighter',
// never anything that clears or reads what is beneath. Pixels are only
// written (putImageData) into an area's own small buffers.
//
// What an area needs is made once and kept in the caller's cache, by the
// area object (a changed area arrives as a new object): its geometry as a
// small grid of pixels, its ground marks, its body buffer and its still
// picture. A still area costs one drawImage per repaint.
// ============================================

import type { MapArea } from '@/types/areas';
import { traceArea, type AreaFrame, type AreaOutline, type AreaPath, type Pt } from '../aoeGeometry';
import {
  AreaBudget, BODY_MAX_SIDE, BODY_PX, BURST_S, DESIGN_PX, FX_HALF_RES, FX_NO_PARTICLES, FX_STILL, STILL_T,
  burstEnvelope, fillBody, frameState, geomFromAlpha, hashId, lookFor, nz, particleCap, rng, rngFor, slotAt,
  type AreaGeom, type Slot,
} from './areaFx';

type Box = { minX: number; minY: number; maxX: number; maxY: number };
type Ctx = CanvasRenderingContext2D;

/** Ground marks: pixels per square, and the longest side of their canvas. */
const DECAL_PX = 38;
const DECAL_MAX_SIDE = 256;
/** Areas kept ready at once; the least recently drawn is dropped first, never one drawn this repaint. */
const MAX_ENTRIES = 24;
const TAU = Math.PI * 2;

interface Body {
  g: AreaGeom;
  img: ImageData;
}

interface Entry {
  key: string;
  /** The repaint it was last drawn in (AreaFxCache.frame). */
  drawn: number;
  seed: number;
  element: string;
  shape: string;
  fill: string;
  outline: AreaOutline;
  origin: Pt;
  angle: number;
  box: Box;
  /** Map pixels per square. */
  gs: number;
  /** The area's size in squares (square squares), and its particle cap. */
  squares: number;
  cap: number;
  /** The geometry at full resolution, which particles are placed by, and the body at each resolution used. */
  full: AreaGeom;
  bodies: Map<number, Body | null>;
  buf: HTMLCanvasElement;
  bctx: Ctx;
  decal: HTMLCanvasElement | null;
  decalPps: number;
  still: HTMLCanvasElement | null;
}

/** The caller's cache: one per map screen, kept across repaints like the drawings' cache. */
export interface AreaFxCache {
  entries: Map<MapArea, Entry | null>;
  /** The areas this screen has seen, and when the burst of a just-placed one ends (performance.now ms). */
  seen: Set<string>;
  bursts: Map<string, number>;
  budget: AreaBudget;
  /** The list the budget was last reset for. */
  areas: readonly MapArea[] | null;
  /** How many things were made for the areas so far: a frame that made one is not counted against the budget. */
  builds: number;
  /** The repaint being drawn, counted by drawAreas. */
  frame: number;
  /** The zoom's power of two the budget was last reset for (drawAreas). */
  zoomStep: number;
  /**
   * A scratch canvas of the view's size, for the ground under the tokens (drawAreas.ts groundBuffer). MapCanvas lends it
   * to the lighting's memory pass as well: each lays its own down before the next draws.
   */
  scratch: { current: HTMLCanvasElement | null };
}

export const createAreaFxCache = (): AreaFxCache => ({ entries: new Map(), seen: new Set(), bursts: new Map(), budget: new AreaBudget(), areas: null, builds: 0, frame: 0, zoomStep: NaN, scratch: { current: null } });

function canvas2d(w: number, h: number): { c: HTMLCanvasElement; x: Ctx } | null {
  try {
    const c = document.createElement('canvas');
    c.width = Math.max(1, w);
    c.height = Math.max(1, h);
    const x = c.getContext('2d');
    return x ? { c, x } : null;
  } catch {
    return null;
  }
}

/** A soft round sprite per colour, made once (no gradient per particle). */
const sprites = new Map<string, HTMLCanvasElement | null>();
function sprite(rgb: string): HTMLCanvasElement | null {
  if (sprites.has(rgb)) return sprites.get(rgb)!;
  const made = canvas2d(64, 64);
  if (made) {
    const g = made.x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, `rgba(${rgb},1)`);
    g.addColorStop(0.35, `rgba(${rgb},.55)`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    made.x.fillStyle = g;
    made.x.fillRect(0, 0, 64, 64);
  }
  sprites.set(rgb, made?.c ?? null);
  return made?.c ?? null;
}

function blob(ctx: Ctx, rgb: string, x: number, y: number, r: number, alpha: number, add = false): void {
  if (alpha <= 0 || r <= 0) return;
  const s = sprite(rgb);
  if (!s) return;
  ctx.globalAlpha = Math.min(1, alpha);
  if (add) ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(s, x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
}

/** A dark hem under a light line, so the line reads on dark and light maps alike. */
function duo(ctx: Ctx, hem: string): void {
  const lw = ctx.lineWidth, st = ctx.strokeStyle;
  ctx.strokeStyle = hem;
  ctx.lineWidth = lw * 2.4;
  ctx.stroke();
  ctx.strokeStyle = st;
  ctx.lineWidth = lw;
  ctx.stroke();
}

// ── Building an area's entry ──

const frameKey = (f: AreaFrame) => `${f.gridSize}|${f.gridType}|${f.gridOffsetX}|${f.gridOffsetY}|${f.feetPerSquare}|${f.coneRule}`;

let scratch: { c: HTMLCanvasElement; x: Ctx } | null = null;

/** The outline filled into a `pps`-per-square buffer over its box (one pixel spare round it), read back once. */
function geomAt(e: Pick<Entry, 'outline' | 'box' | 'gs' | 'origin'>, pps: number): AreaGeom | null {
  const k = pps / e.gs;
  const w = Math.ceil((e.box.maxX - e.box.minX) * k) + 2;
  const h = Math.ceil((e.box.maxY - e.box.minY) * k) + 2;
  if (!scratch) scratch = canvas2d(w, h);
  if (!scratch) return null;
  const { c, x } = scratch;
  if (c.width < w || c.height < h) {
    c.width = Math.max(c.width, w);
    c.height = Math.max(c.height, h);
  }
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.clearRect(0, 0, c.width, c.height);
  x.setTransform(k, 0, 0, k, 1 - e.box.minX * k, 1 - e.box.minY * k);
  traceArea(x, e.outline);
  x.fillStyle = '#fff';
  x.fill();
  x.setTransform(1, 0, 0, 1, 0, 0);
  const rgba = x.getImageData(0, 0, w, h).data;
  const alpha = new Uint8Array(w * h);
  for (let i = 0; i < alpha.length; i++) alpha[i] = rgba[i * 4 + 3];
  return geomFromAlpha(alpha, w, h, pps, (e.origin.x - e.box.minX) * k + 1, (e.origin.y - e.box.minY) * k + 1);
}

/** Buffer pixels per square: the full rate, less for a long area, times `scale`. */
function ppsFor(box: Box, gs: number, perSquare: number, maxSide: number, scale = 1): number {
  const longSq = Math.max(box.maxX - box.minX, box.maxY - box.minY) / gs;
  return Math.min(perSquare, maxSide / Math.max(longSq, 1e-6)) * scale;
}

function makeEntry(area: MapArea, path: AreaPath, box: Box, frame: AreaFrame, fill: string): Entry | null {
  const gs = frame.gridSize;
  const base = { outline: path.outline, box, gs, origin: path.origin };
  const full = geomAt(base, ppsFor(box, gs, BODY_PX, BODY_MAX_SIDE));
  if (!full || full.idx.length === 0) return null;
  const buf = canvas2d(full.w, full.h);
  if (!buf) return null;
  let covered = 0;
  for (const i of full.idx) covered += full.M[i];
  const squares = covered / 255 / (full.pps * full.pps);
  const seed = hashId(area.id);
  const e: Entry = {
    key: frameKey(frame), drawn: 0, seed, element: area.element, shape: area.shape, fill, ...base, angle: area.angle, squares, cap: particleCap(squares),
    full, bodies: new Map(), buf: buf.c, bctx: buf.x, decal: null, decalPps: 1, still: null,
  };
  paintDecal(e);
  return e;
}

/** Let go of an entry's canvases now: iOS Safari frees a canvas's memory late unless it is shrunk. */
function drop(e: Entry | null | undefined): void {
  if (!e) return;
  for (const c of [e.buf, e.decal, e.still]) if (c) c.width = c.height = 0;
}

/** The entry for an area, made the first time it is drawn and again when the map's grid changed. */
function entryFor(cache: AreaFxCache, area: MapArea, path: AreaPath, box: Box, frame: AreaFrame, fill: string): Entry | null {
  let e = cache.entries.get(area);
  if (e !== undefined && (e === null || e.key === frameKey(frame))) {
    // Most recently drawn last, so the oldest is dropped first.
    cache.entries.delete(area);
    cache.entries.set(area, e);
    if (e) e.drawn = cache.frame;
    return e;
  }
  cache.entries.delete(area);
  drop(e);
  if (cache.entries.size >= MAX_ENTRIES) {
    const [oldArea, old] = cache.entries.entries().next().value!;
    // More areas on the screen than are kept: this one is a plain template, rather than every one being made again each repaint.
    if (old && old.drawn === cache.frame) return null;
    cache.entries.delete(oldArea);
    drop(old);
  }
  e = makeEntry(area, path, box, frame, fill);
  cache.builds++;
  if (e) e.drawn = cache.frame;
  cache.entries.set(area, e);
  return e;
}

function bodyAt(e: Entry, scale: number): Body | null {
  const had = e.bodies.get(scale);
  if (had !== undefined) return had;
  const g = scale === 1 ? e.full : geomAt(e, e.full.pps * scale);
  // An area too thin at this resolution stays without a body, rather than being tried every repaint.
  const b = g && g.idx.length > 0 ? { g, img: e.bctx.createImageData(g.w, g.h) } : null;
  e.bodies.set(scale, b);
  return b;
}

// ── Places in an area ──

const toMap = (e: Entry, g: AreaGeom, bx: number, by: number): Pt => ({
  x: e.box.minX + ((bx - 1) * e.gs) / g.pps,
  y: e.box.minY + ((by - 1) * e.gs) / g.pps,
});

/** How deep inside a map point is (0 at the edge, 1 well in), or -1 outside. */
function edgeAt(e: Entry, x: number, y: number): number {
  const g = e.full;
  const bx = Math.floor(((x - e.box.minX) * g.pps) / e.gs + 1);
  const by = Math.floor(((y - e.box.minY) * g.pps) / e.gs + 1);
  if (bx < 0 || by < 0 || bx >= g.w || by >= g.h) return -1;
  const i = by * g.w + bx;
  return g.M[i] ? g.E[i] : -1;
}

/** A point inside, no deeper than `maxE` if given, picked by `rand`. */
function randIn(e: Entry, rand: () => number, maxE = 1, minE = 0): Pt {
  const g = e.full;
  if (!g.idx.length) return { ...e.origin };
  // The first pixel in the band; where 24 tries miss it (a thin band), the closest to it, never the middle.
  let best = 0, off = Infinity;
  for (let n = 0; n < 24 && off > 0; n++) {
    const i = g.idx[Math.floor(rand() * g.idx.length)];
    const miss = Math.max(0, g.E[i] - maxE, minE - g.E[i]);
    if (miss < off) { off = miss; best = i; }
  }
  return toMap(e, g, (best % g.w) + rand(), ((best / g.w) | 0) + rand());
}

function dirAt(e: Entry, p: Pt): Pt {
  const dx = p.x - e.origin.x, dy = p.y - e.origin.y, r = Math.hypot(dx, dy) || 1;
  return { x: dx / r, y: dy / r };
}

/** Where a ray from the origin at `ang` leaves the area. */
function edgePoint(e: Entry, ang: number): Pt {
  const reach = Math.max(e.box.maxX - e.box.minX, e.box.maxY - e.box.minY);
  let last = { ...e.origin };
  for (let d = 0; d < reach; d += reach / 120) {
    const p = { x: e.origin.x + Math.cos(ang) * d, y: e.origin.y + Math.sin(ang) * d };
    if (edgeAt(e, p.x, p.y) < 0) break;
    last = p;
  }
  return last;
}

/** The farthest point of the area from its origin, in map pixels. */
const reachOf = (e: Entry) => (e.full.maxR * e.gs) / e.full.pps;

// ── Ground marks, painted once per area ──

function paintDecal(e: Entry): void {
  const k = e.element;
  if (!['fire', 'cold', 'water', 'acid', 'poison', 'necrotic', 'thunder', 'lightning'].includes(k)) return;
  const pps = ppsFor(e.box, e.gs, DECAL_PX, DECAL_MAX_SIDE);
  const g = geomAt(e, pps);
  if (!g) return;
  const made = canvas2d(g.w, g.h);
  if (!made) return;
  const { c, x: ctx } = made;
  const img = ctx.createImageData(g.w, g.h), d = img.data;
  const r = rng(e.seed);
  const ox = r() * 256, oy = r() * 256;
  // The design's marks were painted at 224 px across 6 squares, its noise at 0.9 of that. Its grain
  // is counted in squares at the full rate; a large area, at fewer pixels a square, keeps the grain
  // in pixels instead, so its marks grow rather than turn to static.
  const DP = 224 / 6;
  const scale = (DP * 0.9) / DECAL_PX;
  // Frost facets: one jittered point per cell of 0.72 squares (at the full rate); where the nearest two are about as near, a crystal edge.
  const C = 0.72 * DECAL_PX;
  const cols = Math.ceil(g.w / C) + 2, rows = Math.ceil(g.h / C) + 2;
  const pts: Array<[number, number, number]> = [];
  if (k === 'cold') for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) {
    const q = rngFor(e.seed, 30, cy * 4096 + cx);
    pts.push([(cx - 1 + q()) * C, (cy - 1 + q()) * C, q()]);
  }
  for (const i of g.idx) {
    const px = i % g.w, py = (i / g.w) | 0, u = px * scale + ox, v = py * scale + oy, n = nz(u, v), en = g.E[i];
    let col: [number, number, number] | null = null;
    let al = 0;
    if (k === 'fire') { col = [25, 14, 8]; al = clampN((n * 0.8 + en * 0.5 - 0.55) * 1.6) * 0.38; }
    else if (k === 'cold') {
      let f1 = 1e9, f2 = 1e9, id = 0;
      const gx = Math.floor(px / C) + 1, gy = Math.floor(py / C) + 1;
      for (let yy = gy - 1; yy <= gy + 1; yy++) for (let xx = gx - 1; xx <= gx + 1; xx++) {
        const p = pts[yy * cols + xx];
        if (!p) continue;
        const dd = (p[0] - px) ** 2 + (p[1] - py) ** 2;
        if (dd < f1) { f2 = f1; f1 = dd; id = p[2]; } else if (dd < f2) f2 = dd;
      }
      const edge = clampN(1 - ((Math.sqrt(f2) - Math.sqrt(f1)) * (DP / DECAL_PX)) / 3), crust = clampN(1.3 - en * 1.3 + (n - 0.5) * 0.9);
      col = edge > 0.5 ? [24, 92, 150] : [196, 228, 250];
      al = crust * (edge > 0.5 ? 0.75 * edge : 0.5 + id * 0.3);
    }
    else if (k === 'water') { col = [8, 24, 52]; al = 0.14 + (1 - en) * 0.1; }
    else if (k === 'acid') { col = [30, 40, 8]; al = clampN((n - 0.5) * 2.2) * 0.35 + (en < 0.15 ? 0.3 * (1 - en / 0.15) : 0); }
    else if (k === 'poison') { col = [36, 50, 8]; al = clampN((n - 0.45) * 2) * 0.25; }
    else if (k === 'necrotic') { col = [14, 8, 20]; al = 0.1 + (1 - Math.abs(2 * nz(u * 1.6, v * 1.6) - 1)) ** 8 * 0.45; }
    else if (k === 'thunder') { col = [40, 36, 32]; al = clampN((n - 0.5) * 2) * 0.18; }
    else if (k === 'lightning') { col = [30, 24, 8]; al = clampN((n - 0.6) * 2) * 0.2; }
    if (!col) continue;
    d[i * 4] = col[0]; d[i * 4 + 1] = col[1]; d[i * 4 + 2] = col[2]; d[i * 4 + 3] = (clampN(al) * g.M[i]);
  }
  ctx.putImageData(img, 0, 0);
  if (k === 'thunder') paintCracks(e, ctx, pps, r);
  e.decal = c;
  e.decalPps = pps;
}

const clampN = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Thunder's cracks from the origin, branching outward, in the decal's pixels. */
function paintCracks(e: Entry, ctx: Ctx, pps: number, r: () => number): void {
  const k = pps / e.gs;
  ctx.save();
  ctx.setTransform(k, 0, 0, k, 1 - e.box.minX * k, 1 - e.box.minY * k);
  traceArea(ctx, e.outline);
  ctx.clip();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // A light hem under a dark line, for each piece of a crack.
  const two = (w: number) => {
    ctx.strokeStyle = 'rgba(214,211,209,.35)';
    ctx.lineWidth = w * 2.2;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(20,18,16,.75)';
    ctx.lineWidth = w;
    ctx.stroke();
  };
  const crack = (x: number, y: number, ang: number, len: number, w: number, depth: number) => {
    ctx.beginPath();
    ctx.moveTo(x, y);
    let px = x, py = y;
    for (let j = 0; j < 6; j++) {
      ang += (r() - 0.5) * 0.7;
      px += (Math.cos(ang) * len) / 6;
      py += (Math.sin(ang) * len) / 6;
      ctx.lineTo(px, py);
      if (depth && r() < 0.3) {
        two(w);
        crack(px, py, ang + (r() < 0.5 ? -1 : 1) * (0.5 + r() * 0.5), len * 0.45, w * 0.6, depth - 1);
        ctx.beginPath();
        ctx.moveTo(px, py);
      }
    }
    two(w);
  };
  const reach = reachOf(e) / e.gs;
  const small = reach < 1;
  const aimed = e.shape === 'cone' || e.shape === 'line';
  const arms = small ? 3 : 7;
  const spread = e.shape === 'line' ? 0.15 : e.shape === 'cone' ? 1 : TAU;
  const base = aimed ? e.angle : r() * TAU;
  for (let j = 0; j < arms; j++) {
    const ang = base + (j / arms - 0.5) * spread + (aimed ? 0 : spread / 2);
    crack(e.origin.x, e.origin.y, ang, e.gs * reach * (small ? 0.6 : 0.8 + r() * 0.4), Math.max(1.5 / k, e.gs * 0.03), 2);
  }
  ctx.restore();
}

// ── Particles and accents, per element, at time t ──

interface FxArgs {
  t: number;
  env: number;
  /** Map pixels per output pixel, for lines that must stay at least one pixel wide. */
  px: number;
  particles: boolean;
  still: boolean;
}

/** The particle slots alive now: about rate × life of them, more in the burst, up to the area's cap. */
function slots(e: Entry, a: FxArgs, kind: number, rate: number, lifeMin: number, lifeMax: number, each: (s: Slot, fade: number) => void): void {
  if (!a.particles) return;
  const base = Math.min(e.cap, rate * ((lifeMin + lifeMax) / 2) * Math.min(1, (e.squares / 36) * 2.2));
  const n = Math.min(e.cap, base * (1 + a.env * 1.5));
  for (let j = 0; j < Math.ceil(n); j++) each(slotAt(e.seed, kind, j, a.t, lifeMin, lifeMax), Math.min(1, n - j));
}

const rnd = (r: () => number, lo: number, hi: number) => lo + r() * (hi - lo);

/** A bolt from one point to another by midpoint displacement, as segments. */
function bolt(r: () => number, x1: number, y1: number, x2: number, y2: number, spread: number, depth: number, out: number[][]): void {
  if (depth === 0) { out.push([x1, y1, x2, y2]); return; }
  const mx = (x1 + x2) / 2 + rnd(r, -spread, spread), my = (y1 + y2) / 2 + rnd(r, -spread, spread);
  bolt(r, x1, y1, mx, my, spread / 2, depth - 1, out);
  bolt(r, mx, my, x2, y2, spread / 2, depth - 1, out);
  if (depth > 2 && r() < 0.4) bolt(r, mx, my, mx + rnd(r, -spread, spread) * 1.8, my + rnd(r, -spread, spread) * 1.8, spread / 2, depth - 2, out);
}
function strokeSegs(ctx: Ctx, segs: number[][]): void {
  ctx.beginPath();
  for (const [x1, y1, x2, y2] of segs) { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); }
  ctx.stroke();
}

const STRIKE_EVERY = 0.9;
/** Strike `n` of series `series` (1 only during the burst): when, its bolt, and whether it strikes twice. */
function strike(e: Entry, series: number, n: number) {
  const r = rngFor(e.seed, 7 + series, n);
  const at = (n + series * 0.5) * STRIKE_EVERY + r() * STRIKE_EVERY * 0.6;
  const twice = r() < 0.35;
  const an = r() * TAU;
  const p1 = edgePoint(e, an);
  const p2 = r() < 0.5 ? edgePoint(e, an + Math.PI + rnd(r, -0.6, 0.6)) : { x: e.origin.x + rnd(r, -1, 1) * e.gs, y: e.origin.y + rnd(r, -1, 1) * e.gs };
  const segs: number[][] = [];
  bolt(r, p1.x, p1.y, p2.x, p2.y, Math.max(e.gs * 0.54, reachOf(e) * 0.24), 6, segs);
  return { at, twice, segs, r };
}

/** Lightning's burn marks of the last strikes, fading over seconds: drawn each frame, never punched out. */
function scorch(ctx: Ctx, e: Entry, a: FxArgs): void {
  const c = e.gs;
  const cur = Math.floor(a.t / STRIKE_EVERY);
  ctx.lineCap = 'round';
  for (let n = cur - 8; n <= cur; n++) {
    const s = strike(e, 0, n);
    const age = a.t - s.at;
    if (age < 0) continue;
    const fade = Math.exp(-0.35 * age);
    ctx.strokeStyle = `rgba(28,20,6,${0.28 * fade})`;
    ctx.lineWidth = c * 0.1;
    strokeSegs(ctx, s.segs);
    const [x1, y1] = s.segs[0], last = s.segs[s.segs.length - 1];
    blob(ctx, '20,14,4', x1, y1, c * 0.5, 0.5 * fade);
    blob(ctx, '20,14,4', last[2], last[3], c * 0.5, 0.5 * fade);
  }
}

function lightning(ctx: Ctx, e: Entry, a: FxArgs): void {
  const c = e.gs;
  const shown: Array<{ segs: number[][]; age: number }> = [];
  const sparks: Array<{ s: ReturnType<typeof strike>; age: number }> = [];
  for (const series of a.env > 0 ? [0, 1] : [0]) {
    const cur = Math.floor(a.t / STRIKE_EVERY);
    for (let n = cur - 1; n <= cur; n++) {
      const s = strike(e, series, n);
      const age = a.t - s.at;
      if (age >= 0 && age < 0.32) shown.push({ segs: s.segs, age });
      if (s.twice && age - 0.09 >= 0 && age - 0.09 < 0.32) shown.push({ segs: s.segs, age: age - 0.09 });
      if (age >= 0 && age < 0.45) sparks.push({ s, age });
    }
  }
  if (a.still && shown.length === 0) {
    const segs: number[][] = [];
    const p1 = edgePoint(e, 0.6), p2 = edgePoint(e, 0.6 + Math.PI);
    bolt(rngFor(e.seed, 11), p1.x, p1.y, p2.x, p2.y, Math.max(e.gs * 0.54, reachOf(e) * 0.24), 6, segs);
    shown.push({ segs, age: 0.02 });
  }
  let flash = 0;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const b of shown) {
    const k = b.age / 0.32;
    if (k < 0.25) {
      // The strike: a wide glow, a dark hem, a white-hot core.
      flash = Math.max(flash, 1 - k * 4);
      ctx.strokeStyle = 'rgba(250,204,21,.35)'; ctx.lineWidth = c * 0.32; strokeSegs(ctx, b.segs);
      ctx.strokeStyle = 'rgba(66,32,6,.55)'; ctx.lineWidth = c * 0.11; strokeSegs(ctx, b.segs);
      ctx.strokeStyle = 'rgba(254,249,195,1)'; ctx.lineWidth = c * 0.06; strokeSegs(ctx, b.segs);
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = Math.max(a.px, c * 0.025); strokeSegs(ctx, b.segs);
      ctx.globalCompositeOperation = 'source-over';
    } else {
      // The afterimage: thin, violet-blue, fading.
      ctx.strokeStyle = `rgba(196,181,253,${(1 - (k - 0.25) / 0.75) * 0.6})`;
      ctx.lineWidth = Math.max(a.px, c * 0.04);
      strokeSegs(ctx, b.segs);
    }
  }
  if (flash > 0) {
    ctx.fillStyle = `rgba(254,249,195,${flash * 0.22})`;
    ctx.fillRect(e.box.minX, e.box.minY, e.box.maxX - e.box.minX, e.box.maxY - e.box.minY);
  }
  if (!a.particles) return;
  // Sparks flung from where it touched down, slowing as they go.
  for (const { s, age } of sparks) {
    const [x1, y1] = s.segs[0], last = s.segs[s.segs.length - 1];
    const r = rngFor(e.seed, 12, Math.floor(s.at * 1000));
    for (const [x, y] of [[x1, y1], [last[2], last[3]]]) {
      for (let j = 0; j < 6; j++) {
        const vx = rnd(r, -1, 1) * c * 2.4, vy = rnd(r, -1, 1) * c * 2.4, life = rnd(r, 0.2, 0.45);
        if (age >= life) continue;
        const go = (1 - Math.exp(-3.16 * age)) / 3.16;
        blob(ctx, '254,240,138', x + vx * go, y + vy * go, c * 0.12, 1 - age / life, true);
      }
    }
  }
}

function fire(ctx: Ctx, e: Entry, a: FxArgs): void {
  const c = e.gs;
  // Flares: two now and then, more in the burst.
  for (let j = 0; j < (a.env > 0 ? 4 : 2); j++) {
    const s = slotAt(e.seed, 1, j, a.t, 0.6, 1.4);
    if (s.age >= 0.45) continue;
    const k = s.age / 0.45, p = randIn(e, s.rand);
    blob(ctx, '255,170,60', p.x, p.y, c * (0.5 + k * 0.7), (1 - k) * 0.55);
    blob(ctx, '255,240,200', p.x, p.y, c * 0.25 * (1 - k), (1 - k) * 0.8, true);
  }
  slots(e, a, 2, 26, 0.6, 1.4, (s, fade) => {
    const p = randIn(e, s.rand), d = dirAt(e, p), r = rnd(s.rand, 0.05, 0.1) * c;
    const vx = d.x * c * 0.25 + rnd(s.rand, -0.3, 0.3) * c, vy = d.y * c * 0.25 + rnd(s.rand, -0.3, 0.3) * c;
    const x = p.x + vx * s.age, y = p.y + vy * s.age, sw = 1 + Math.sin(s.k * Math.PI) * 0.3;
    blob(ctx, '234,88,12', x, y, r * 3.2 * sw, 0.45 * (1 - s.k) * fade);
    blob(ctx, '255,214,130', x, y, r * sw, (1 - s.k) * fade, true);
  });
}

function cold(ctx: Ctx, e: Entry, a: FxArgs): void {
  const c = e.gs;
  // Glints on the crust: a few small four-point stars that twinkle in turn, near the edge only.
  const glints = Math.min(10, Math.max(2, Math.round(e.squares / 5)));
  for (let j = 0; j < glints; j++) {
    const tw = Math.max(0, Math.sin(a.t * 1.3 + j * 2.4)) ** 14;
    // A faint one reads as a stray plus sign.
    if (tw < 0.35) continue;
    // A whole star: never so close to the edge that the outline cuts an arm off (it then reads as an "L").
    const { x, y } = randIn(e, rngFor(e.seed, 20, j), 0.3, 0.1), r = c * 0.16 * tw;
    ctx.fillStyle = `rgba(255,255,255,${tw})`;
    ctx.strokeStyle = 'rgba(12,74,110,.45)';
    ctx.lineWidth = a.px;
    // Arms that taper to a point, so it is a sparkle and no plus.
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    for (const [dx, dy] of [[r, 0], [0, r], [-r, 0], [0, -r]]) ctx.quadraticCurveTo(x, y, x + dx, y + dy);
    ctx.stroke();
    ctx.fill();
    blob(ctx, '224,242,254', x, y, r * 0.55, tw * 0.6, true);
  }
  // Snow drifting with the wind.
  ctx.lineWidth = a.px;
  slots(e, a, 3, 6, 2.5, 4.5, (s, fade) => {
    // Out of the middle, which is nearly clear: what little is left of a flake there reads as a grey dot.
    const p = randIn(e, s.rand, 0.35), r = rnd(s.rand, 0.03, 0.06) * c;
    const x = p.x + c * rnd(s.rand, 0.15, 0.3) * s.age + Math.sin(a.t * 2 + p.y / c) * c * 0.06, y = p.y + c * rnd(s.rand, 0.05, 0.12) * s.age;
    const al = Math.sin(s.k * Math.PI) * fade;
    ctx.fillStyle = `rgba(255,255,255,${al * 0.95})`;
    ctx.strokeStyle = `rgba(30,64,100,${al * 0.35})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
    ctx.stroke();
  });
}

function water(ctx: Ctx, e: Entry, a: FxArgs): void {
  const c = e.gs;
  // Sun glitter on the crests.
  slots(e, a, 4, 24, 0.25, 0.6, (s, fade) => {
    const p = randIn(e, s.rand, 0.9), r = c * rnd(s.rand, 0.05, 0.1), tw = Math.sin(s.k * Math.PI) * fade;
    blob(ctx, '191,219,254', p.x, p.y, r * 3, tw * 0.5);
    blob(ctx, '255,255,255', p.x, p.y, r * tw, tw, true);
  });
  // Now and then a ring.
  if (!a.particles) return;
  for (let j = 0; j < 2; j++) {
    const s = slotAt(e.seed, 5, j, a.t, 1.6, 2.6);
    if (s.rand() < 0.5) continue;
    const p = randIn(e, s.rand, 0.9), R = c * rnd(s.rand, 0.6, 1);
    ctx.lineWidth = Math.max(a.px, c * 0.02);
    for (let i = 0; i < 3; i++) {
      const r = (s.k - i * 0.14) * R;
      if (r <= 0) continue;
      ctx.strokeStyle = `rgba(224,236,255,${(1 - s.k) * 0.6})`;
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, r, r * 0.85, 0, 0, TAU);
      duo(ctx, 'rgba(30,58,138,.4)');
    }
  }
}

function acid(ctx: Ctx, e: Entry, a: FxArgs): void {
  const c = e.gs;
  slots(e, a, 6, 7, 1, 2.2, (s, fade) => {
    const p = randIn(e, s.rand), pr = rnd(s.rand, 0.1, 0.22) * c;
    ctx.globalAlpha = fade;
    ctx.lineWidth = Math.max(a.px, c * 0.03);
    if (s.k < 0.82) {
      // A bubble swelling.
      const r = pr * (0.35 + s.k);
      ctx.fillStyle = 'rgba(190,242,100,.3)';
      ctx.strokeStyle = 'rgba(236,252,203,.8)';
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, TAU);
      ctx.fill();
      duo(ctx, 'rgba(26,46,5,.55)');
      blob(ctx, '255,255,255', p.x - r * 0.35, p.y - r * 0.35, r * 0.45, 0.75 * fade);
    } else {
      // It pops: a ring and a few droplets flung out.
      const q = (s.k - 0.82) / 0.18, r = pr * 1.2 * (1 + q * 1.4);
      ctx.strokeStyle = `rgba(236,252,203,${0.8 * (1 - q)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, TAU);
      duo(ctx, `rgba(26,46,5,${0.5 * (1 - q)})`);
      ctx.fillStyle = `rgba(190,242,100,${1 - q})`;
      for (let j = 0; j < 5; j++) {
        const an = j * 1.257 + pr, dd = pr * (1 + q * 2.4);
        ctx.beginPath();
        ctx.arc(p.x + Math.cos(an) * dd, p.y + Math.sin(an) * dd, Math.max(a.px, c * 0.03), 0, TAU);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  });
}

function necrotic(ctx: Ctx, e: Entry, a: FxArgs): void {
  const c = e.gs, o = e.origin;
  // Shadows drawn in towards where it starts.
  slots(e, a, 7, 7, 1.5, 2.8, (s, fade) => {
    const p = randIn(e, s.rand, 0.6), r = rnd(s.rand, 0.12, 0.22) * c, pull = Math.exp(-0.55 * s.age);
    const x = o.x + (p.x - o.x) * pull, y = o.y + (p.y - o.y) * pull, al = Math.sin(s.k * Math.PI) * fade;
    blob(ctx, '10,4,20', x, y, r * 2.6 * (1 - s.k * 0.5), al * 0.7);
    blob(ctx, '167,139,250', x, y, r * 0.5, al * 0.6, true);
  });
}

function radiant(ctx: Ctx, e: Entry, a: FxArgs): void {
  const c = e.gs;
  ctx.lineCap = 'round';
  let j = 0;
  slots(e, a, 8, 9, 0.9, 1.8, (s, fade) => {
    const p = randIn(e, s.rand, 0.55, 0.2), d = dirAt(e, p), r = rnd(s.rand, 0.06, 0.11) * c, al = Math.sin(s.k * Math.PI) * fade; // well in, so its cross stays whole
    const x = p.x + d.x * c * 0.15 * s.age, y = p.y + d.y * c * 0.15 * s.age;
    blob(ctx, '250,204,21', x, y, r * 3 * (0.6 + s.k * 0.6), al * 0.5);
    blob(ctx, '255,251,235', x, y, r * (0.6 + s.k * 0.6), al, true);
    // A cross on every third only, and short: more read as stray crosshairs.
    if (j++ % 3 === 0 && al > 0.93) {
      const rr = r * 1.4;
      ctx.strokeStyle = `rgba(255,251,235,${al})`;
      ctx.lineWidth = Math.max(a.px, c * 0.02);
      ctx.beginPath();
      ctx.moveTo(x - rr, y); ctx.lineTo(x + rr, y); ctx.moveTo(x, y - rr); ctx.lineTo(x, y + rr);
      duo(ctx, 'rgba(161,98,7,.45)');
    }
  });
}

function thunder(ctx: Ctx, e: Entry, a: FxArgs): void {
  const c = e.gs, o = e.origin, f = frameState('thunder', e.seed, a.t, 0), reach = reachOf(e);
  if (f.p < 1 && f.R > 0.25) {
    // The wave running out from where it starts.
    ctx.strokeStyle = `rgba(245,245,244,${0.9 * (1 - f.p * 0.6)})`;
    ctx.lineWidth = (1 - f.p) * c * 0.05 + 1.5 * a.px;
    ctx.beginPath();
    ctx.arc(o.x, o.y, f.R * reach, 0, TAU);
    duo(ctx, 'rgba(28,25,23,.5)');
  }
  if (!a.particles) return;
  // Dust thrown up where the wave passed.
  const wave = Math.floor(a.t / 1.7), lt = a.t - wave * 1.7, m = Math.min(36, Math.round(e.cap));
  for (let j = 0; j < m; j++) {
    const at = 0.08 + (j / m) * 0.72;
    if (lt < at) break;
    const r = rngFor(e.seed, 9, wave * 64 + j), life = rnd(r, 0.5, 0.9), age = lt - at;
    if (age >= life) continue;
    const an = r() * TAU, ps = at / 0.8, R = (1 - (1 - ps) ** 3) * 1.05 * reach;
    const x0 = o.x + Math.cos(an) * R, y0 = o.y + Math.sin(an) * R;
    if (edgeAt(e, x0, y0) < 0) continue;
    const k = age / life;
    blob(ctx, '168,162,158', x0 + Math.cos(an) * c * 0.5 * age, y0 + Math.sin(an) * c * 0.5 * age, rnd(r, 0.2, 0.35) * c * (1 + k), (1 - k) * 0.45);
  }
}

function force(ctx: Ctx, e: Entry, a: FxArgs): void {
  const c = e.gs, { box } = e, bw = box.maxX - box.minX, bh = box.maxY - box.minY;
  // Cells of 0.43 squares as designed, but no more than about 30 across a large area.
  const h = Math.max((c * 6) / 14, Math.max(bw, bh) / (Math.sqrt(3) * 30)), w = Math.sqrt(3) * h, sheen = ((a.t * 0.28) % 1.8) - 0.4;
  // The honeycomb, in a few brightness steps so a large area strokes a few paths, not one per cell.
  const STEPS = 6;
  const cells: number[][] = Array.from({ length: STEPS }, () => []);
  for (let row = -1; row < bh / (h * 1.5) + 1; row++) for (let col = -1; col < bw / w + 1; col++) {
    const x = col * w + (row % 2 ? w / 2 : 0), y = row * h * 1.5;
    const band = Math.exp(-(((x / bw + y / bh) / 2 - sheen) ** 2) * 60);
    const al = 0.14 + 0.6 * band + 0.05 * Math.sin(a.t * 2 + (x / c) * 3.7 + (y / c) * 2.2);
    cells[Math.max(0, Math.min(STEPS - 1, Math.floor(((al - 0.09) / 0.7) * STEPS)))].push(box.minX + x, box.minY + y);
  }
  ctx.lineWidth = Math.max(a.px, c * 0.018);
  cells.forEach((xy, i) => {
    if (xy.length === 0) return;
    ctx.beginPath();
    for (let n = 0; n < xy.length; n += 2) {
      for (let k = 0; k < 6; k++) {
        const an = (Math.PI / 3) * k + Math.PI / 6, px = xy[n] + Math.cos(an) * h * 0.94, py = xy[n + 1] + Math.sin(an) * h * 0.94;
        if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      }
      ctx.closePath();
    }
    ctx.strokeStyle = `rgba(237,233,254,${0.09 + ((i + 0.5) / STEPS) * 0.7})`;
    duo(ctx, 'rgba(76,29,149,.35)');
  });
  slots(e, a, 10, 3, 0.4, 0.8, (s, fade) => {
    const p = randIn(e, s.rand, 0.12), r = rnd(s.rand, 0.12, 0.2) * c, sw = Math.sin(s.k * Math.PI);
    blob(ctx, '237,233,254', p.x, p.y, r * sw, sw * fade, true);
  });
}

function psychic(ctx: Ctx, e: Entry, a: FxArgs): void {
  const c = e.gs, o = e.origin;
  // Motes drawn into a spiral: closer each moment, turning faster near the middle.
  slots(e, a, 11, 10, 1.4, 2.6, (s, fade) => {
    const p = randIn(e, s.rand, 0.7), r = rnd(s.rand, 0.05, 0.09) * c;
    const d0 = Math.hypot(p.x - o.x, p.y - o.y) / c, a0 = Math.atan2(p.y - o.y, p.x - o.x), K = 0.35, C0 = 0.375;
    const d = d0 * Math.exp(-K * s.age);
    const turned = 1.4 * s.age + (0.5 / C0) * (s.age + (Math.log(d + C0) - Math.log(d0 + C0)) / K);
    const x = o.x + Math.cos(a0 - turned) * d * c, y = o.y + Math.sin(a0 - turned) * d * c, al = Math.sin(s.k * Math.PI) * fade;
    blob(ctx, '236,72,153', x, y, r * 3, al * 0.5);
    blob(ctx, '253,242,248', x, y, r, al, true);
  });
}

const FX: Record<string, (ctx: Ctx, e: Entry, a: FxArgs) => void> = { fire, cold, water, lightning, acid, necrotic, radiant, thunder, force, psychic };

// ── One frame of an area ──

/** Everything inside the template, on a context that draws in map pixels. */
function paintFrame(ctx: Ctx, e: Entry, a: FxArgs, scale: number): void {
  const { box, gs } = e;
  ctx.save();
  traceArea(ctx, e.outline);
  ctx.clip();
  ctx.imageSmoothingEnabled = true;
  if (e.decal) {
    const k = gs / e.decalPps;
    ctx.drawImage(e.decal, box.minX - k, box.minY - k, e.decal.width * k, e.decal.height * k);
  }
  if (e.element === 'lightning') scorch(ctx, e, a);
  ctx.globalAlpha = 0.5;
  ctx.fillStyle = e.fill;
  ctx.fillRect(box.minX, box.minY, box.maxX - box.minX, box.maxY - box.minY);
  ctx.globalAlpha = 1;
  const look = lookFor(e.element);
  const b = look ? bodyAt(e, scale) : null;
  if (look && b) {
    // The noise's grain in buffer pixels at the full rate: a large area (capped buffer) grows its grain rather than aliasing.
    fillBody(b.img.data, b.g, look, frameState(e.element, e.seed, a.t, a.env), e.seed, (DESIGN_PX * e.full.pps) / (BODY_PX * b.g.pps));
    if (e.buf.width !== b.g.w || e.buf.height !== b.g.h) {
      e.buf.width = b.g.w;
      e.buf.height = b.g.h;
    }
    e.bctx.putImageData(b.img, 0, 0);
    const k = gs / b.g.pps;
    ctx.drawImage(e.buf, 0, 0, b.g.w, b.g.h, box.minX - k, box.minY - k, b.g.w * k, b.g.h * k);
  }
  FX[e.element]?.(ctx, e, a);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore();
}

/** The still picture: the whole frame at STILL_T, at the ground marks' resolution, made once. */
function stillOf(e: Entry): HTMLCanvasElement | null {
  if (e.still) return e.still;
  const pps = e.decal ? e.decalPps : ppsFor(e.box, e.gs, DECAL_PX, DECAL_MAX_SIDE);
  const k = pps / e.gs;
  const made = canvas2d(Math.ceil((e.box.maxX - e.box.minX) * k) + 2, Math.ceil((e.box.maxY - e.box.minY) * k) + 2);
  if (!made) return null;
  made.x.setTransform(k, 0, 0, k, 1 - e.box.minX * k, 1 - e.box.minY * k);
  paintFrame(made.x, e, { t: STILL_T, env: 0, px: 1 / k, particles: true, still: true }, 1);
  e.still = made.c;
  return e.still;
}

/**
 * Draw an area's effect on `ctx` (in map pixels): moving at `now`
 * (performance.now ms), or its still picture when `now` is null.
 * `level` is the budget's (areaFx.ts). False when there is no effect to
 * draw here (no canvas on this page, or an area too thin to cover a
 * pixel): the caller fills the template plainly instead.
 */
export function drawAreaFx(
  ctx: Ctx, cache: AreaFxCache, area: MapArea, path: AreaPath, box: Box, frame: AreaFrame,
  fill: string, zoom: number, now: number | null, level: number,
): boolean {
  // No grid size, no squares to size the effect by: a plain template.
  if (!lookFor(area.element) || !(frame.gridSize > 0)) return false;
  if (!cache.seen.has(area.id)) {
    cache.seen.add(area.id);
    // Just placed (the server's clock and this one may differ a little): a strong start, calming down.
    const age = Date.now() - Date.parse(area.createdAt);
    if (now !== null && age < 3000 && age > -10000) cache.bursts.set(area.id, now + BURST_S * 1000);
  }
  const e = entryFor(cache, area, path, box, frame, fill);
  if (!e) return false;
  const k = e.gs;
  if (now === null || level >= FX_STILL) {
    const still = stillOf(e);
    if (!still) return false;
    const s = k / (e.decal ? e.decalPps : ppsFor(e.box, e.gs, DECAL_PX, DECAL_MAX_SIDE));
    ctx.save();
    traceArea(ctx, e.outline);
    ctx.clip();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(still, box.minX - s, box.minY - s, still.width * s, still.height * s);
    ctx.restore();
    return true;
  }
  const burstEnd = cache.bursts.get(area.id);
  const env = burstEnd === undefined ? 0 : burstEnvelope((burstEnd - now) / 1000);
  if (burstEnd !== undefined && env === 0) cache.bursts.delete(area.id);
  // Fewer buffer pixels when a square is small on the screen, and at the budget's half-resolution step.
  const onScreen = k * zoom;
  const scale = Math.min(level >= FX_HALF_RES ? 0.5 : 1, onScreen < BODY_PX / 2 ? 0.25 : onScreen < BODY_PX ? 0.5 : 1);
  if (!e.bodies.has(scale)) cache.builds++;
  paintFrame(ctx, e, { t: now / 1000, env, px: 1 / zoom, particles: level < FX_NO_PARTICLES, still: false }, scale);
  return true;
}

/** Thunder shakes its edge a little as the wave hits it: the stroke's offset now, in map pixels. */
export function edgeShake(area: MapArea, gs: number, now: number | null): Pt | null {
  if (area.element !== 'thunder' || now === null) return null;
  const p = ((now / 1000) % 1.7) / 0.8;
  if (p <= 0.8 || p >= 1.2) return null;
  const r = rngFor(hashId(area.id), 3, Math.floor(now / 33)), q = gs * 0.03;
  return { x: (r() - 0.5) * q * 2, y: (r() - 0.5) * q * 2 };
}

/** Forget the effects of areas no longer on the map, and start the budget over for the new list. */
export function areasChanged(cache: AreaFxCache, areas: readonly MapArea[]): void {
  if (cache.areas === areas) return;
  cache.areas = areas;
  cache.budget.reset();
  const kept = new Set(areas);
  for (const [a, e] of [...cache.entries]) {
    if (kept.has(a)) continue;
    cache.entries.delete(a);
    drop(e);
  }
  const ids = new Set(areas.map((a) => a.id));
  for (const id of [...cache.seen]) if (!ids.has(id)) cache.seen.delete(id);
  for (const id of [...cache.bursts.keys()]) if (!ids.has(id)) cache.bursts.delete(id);
}

