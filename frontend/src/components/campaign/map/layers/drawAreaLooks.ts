// ============================================
// How a spell area looks (ui-design-rules §5, approved by picture and video 25.12.):
// the exact shape with one thin crisp edge on a dark hem, the filling strongest at
// the edge and nearly clear in the middle, UNDER the tokens, with a few light
// wisps over them. Ten much-played spells have a look of their own, chosen by the
// spell's name; every other area goes by its element (drawAreas.ts).
// Painting never decides what is seen: a creature the viewer is sent is drawn over
// the ground pass as ever.
// ============================================

import type { MapArea } from '@/types/areas';
import { areaBounds, traceArea, type AreaOutline, type Pt } from '@/utils/areaGeometry';
import { hashId, rng } from './areaFx';

export type SpellLook = 'web' | 'moonbeam' | 'darkness' | 'fogCloud' | 'spiritGuardians'
  | 'wallOfFire' | 'entangle' | 'silence' | 'grease' | 'spikeGrowth';

/** Each look's own colour (edge, rim, plate, dot), as "r g b". */
export const LOOK_RGB: Record<SpellLook, string> = {
  web: '232 232 222', moonbeam: '196 214 255', darkness: '146 126 204', fogCloud: '214 219 226',
  spiritGuardians: '250 204 21', wallOfFire: '249 115 22', entangle: '126 190 92', silence: '166 182 214',
  grease: '196 170 96', spikeGrowth: '190 184 128',
};

const LOOK_NAMES: ReadonlyMap<string, SpellLook> = new Map([
  ['web', 'web'], ['moonbeam', 'moonbeam'], ['darkness', 'darkness'], ['fog cloud', 'fogCloud'],
  ['spirit guardians', 'spiritGuardians'], ['wall of fire', 'wallOfFire'], ['entangle', 'entangle'],
  ['silence', 'silence'], ['grease', 'grease'], ['spike growth', 'spikeGrowth'],
]);

/** The look of a spell's own name, or null: the area goes by its element. */
export const lookOf = (name: string | null | undefined): SpellLook | null => (name ? LOOK_NAMES.get(name.trim().toLowerCase()) ?? null : null);

/** An area nothing can be seen through: heavily obscured or magical darkness. */
export const hidesSight = (area: Pick<MapArea, 'effect'>, look: SpellLook | null): boolean =>
  look === 'darkness' || look === 'fogCloud' || area.effect === 'heavilyObscured' || area.effect === 'magicalDarkness';

/** How long a just-cast instant spell bursts, in seconds. */
export const BURST = 0.8;

/** What one area's drawing needs. `ctx` draws in map pixels. */
export interface LookDraw {
  ctx: CanvasRenderingContext2D;
  outline: AreaOutline;
  look: SpellLook | null;
  /** The area's colour, "r g b". */
  rgb: string;
  /** Seconds; a fixed value holds the picture still. */
  t: number;
  /** A grid square in map pixels. */
  cell: number;
  zoom: number;
  seed: string;
}

const TAU = Math.PI * 2;

/** `rgb` ("r g b") with an alpha. */
export const withAlpha = (rgb: string, a: number) => `rgba(${rgb.split(' ').join(', ')}, ${Math.max(0, Math.min(1, a))})`;

/** The "r g b" of an `rgba(r, g, b, a)` colour. */
export const rgbOf = (colour: string): string => (colour.match(/\d+(\.\d+)?/g) ?? ['255', '255', '255']).slice(0, 3).join(' ');

/** A polygon's points; a sector as its apex and points along its arc. */
function corners(o: Extract<AreaOutline, { kind: 'polygon' | 'sector' }>): Pt[] {
  if (o.kind === 'polygon') return o.points;
  const arc = Array.from({ length: 13 }, (_, i) => {
    const a = o.from + ((o.to - o.from) * i) / 12;
    return { x: o.centre.x + Math.cos(a) * o.radius, y: o.centre.y + Math.sin(a) * o.radius };
  });
  return [o.centre, ...arc];
}

/** The middle of the shape (a sector's centre of area, not its apex). */
export function centreOf(o: AreaOutline): Pt {
  if (o.kind === 'circle') return o.centre;
  if (o.kind === 'sector') {
    const half = (o.to - o.from) / 2, mid = o.from + half, d = (2 * o.radius * Math.sin(half)) / (3 * half);
    return { x: o.centre.x + Math.cos(mid) * d, y: o.centre.y + Math.sin(mid) * d };
  }
  return { x: o.points.reduce((s, p) => s + p.x, 0) / o.points.length, y: o.points.reduce((s, p) => s + p.y, 0) / o.points.length };
}

/** The point a share `u` of the way round the edge. */
export function edgeAt(o: AreaOutline, u: number): Pt {
  if (o.kind === 'circle') return { x: o.centre.x + Math.cos(u * TAU) * o.radius, y: o.centre.y + Math.sin(u * TAU) * o.radius };
  const points = corners(o);
  const sides = points.map((a, i) => {
    const b = points[(i + 1) % points.length];
    return { a, b, len: Math.hypot(b.x - a.x, b.y - a.y) };
  });
  let at = (((u % 1) + 1) % 1) * sides.reduce((s, side) => s + side.len, 0);
  for (const { a, b, len } of sides) {
    if (at <= len && len > 0) return { x: a.x + ((b.x - a.x) * at) / len, y: a.y + ((b.y - a.y) * at) / len };
    at -= len;
  }
  return points[0];
}

/** From the edge (`d` 0) towards the middle (`d` 1). */
function inward(o: AreaOutline, u: number, d: number): Pt {
  const e = edgeAt(o, u), m = centreOf(o);
  return { x: e.x + (m.x - e.x) * d, y: e.y + (m.y - e.y) * d };
}

/** Half the shape's narrower side: how far its marks reach from the middle. */
function sizeOf(o: AreaOutline): number {
  if (o.kind === 'sector') return o.radius * 0.6;
  const b = areaBounds(o);
  return Math.min(b.maxX - b.minX, b.maxY - b.minY) / 2;
}

function clipped(ctx: CanvasRenderingContext2D, outline: AreaOutline, draw: () => void) {
  ctx.save();
  traceArea(ctx, outline);
  ctx.clip();
  draw();
  ctx.restore();
}

/** A soft round mark, the colour at its centre and nothing at its rim. */
function soft(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rgb: string, a: number) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, withAlpha(rgb, a));
  g.addColorStop(1, withAlpha(rgb, 0));
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

/** Colour strongest along the edge, the middle left nearly clear. Works for every shape. */
export function drawRim(ctx: CanvasRenderingContext2D, outline: AreaOutline, rgb: string, cell: number, strength = 1) {
  clipped(ctx, outline, () => {
    // The clip keeps the outline as the current path: filled and stroked as it is.
    ctx.fillStyle = withAlpha(rgb, 0.05 * strength);
    ctx.fill();
    // Twelve thin steps, denser at the edge: a few wide ones show as nested bands.
    for (let i = 12; i > 0; i--) {
      ctx.lineWidth = 1.3 * (i / 12) ** 1.6 * cell * 2;
      ctx.strokeStyle = withAlpha(rgb, 0.026 * strength);
      ctx.stroke();
    }
  });
}

/** The edge: the exact shape, one thin crisp line on a dark hem. `dash` for the DM's own areas, `selected` white and wider. */
export function drawEdge(ctx: CanvasRenderingContext2D, outline: AreaOutline, rgb: string, zoom: number, opts: { /** Screen px on and off: the DM's own areas, a move's target. */ dash?: [number, number]; selected?: boolean } = {}) {
  ctx.save();
  traceArea(ctx, outline);
  ctx.lineWidth = (opts.selected ? 6 : 4) / zoom;
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
  ctx.stroke();
  if (opts.dash) ctx.setLineDash(opts.dash.map((v) => v / zoom));
  ctx.lineWidth = (opts.selected ? 4 : 2) / zoom;
  ctx.strokeStyle = opts.selected ? 'rgba(255, 255, 255, 0.95)' : withAlpha(rgb, 0.95);
  ctx.stroke();
  ctx.restore();
}

/** Puffs of cloud or smoke, most near the edge, drifting slowly. */
function puffs(d: LookDraw, rgb: string, count: number, alpha: number, deep: number) {
  const r = rng(hashId(d.seed));
  for (let i = 0; i < count; i++) {
    const u = r(), depth = r() * r() * deep, size = (0.55 + r() * 0.75) * d.cell, phase = r() * TAU;
    const p = inward(d.outline, u + 0.006 * Math.sin(d.t * 0.35 + phase), depth);
    soft(d.ctx, p.x + Math.sin(d.t * 0.5 + phase) * d.cell * 0.12, p.y + Math.cos(d.t * 0.4 + phase) * d.cell * 0.12, size, rgb, alpha);
  }
}

function flames(d: LookDraw) {
  const { ctx, cell, t } = d;
  const b = areaBounds(d.outline);
  const wide = b.maxX - b.minX >= b.maxY - b.minY;
  const long = wide ? b.maxX - b.minX : b.maxY - b.minY;
  const short = wide ? b.maxY - b.minY : b.maxX - b.minX;
  const r = rng(hashId(d.seed));
  // A wall a mile long gets no more flames than one of 60 squares.
  for (let i = 0; i < Math.min(300, (long / cell) * 5); i++) {
    const along = r() * long, across = (0.25 + r() * 0.5) * short, phase = r() * TAU, speed = 1.6 + r() * 1.4;
    const beat = 0.5 + 0.5 * Math.sin(t * speed + phase);
    const x = wide ? b.minX + along : b.minX + across;
    const y = (wide ? b.minY + across : b.minY + along) - beat * cell * 0.12;
    soft(ctx, x, y, cell * (0.28 + 0.22 * beat), '234 88 12', 0.5);
    soft(ctx, x, y, cell * (0.1 + 0.1 * beat), '253 224 71', 0.6);
  }
}

/** A web's spokes and sagging rings, or (`over`) three slack threads across whatever stands inside. */
function strands(d: LookDraw, over: boolean) {
  const { ctx, outline, t, zoom } = d;
  const r = rng(hashId(d.seed));
  const spokes = Array.from({ length: 16 }, (_, i) => (i + 0.3 * r()) / 16);
  // A dark hem under each light strand, so it reads on a pale floor too.
  const duo = (style: string | CanvasGradient, a: number) => {
    ctx.lineWidth = 2.6 / zoom;
    ctx.strokeStyle = withAlpha('20 18 24', a * 0.6);
    ctx.stroke();
    ctx.lineWidth = 1.2 / zoom;
    ctx.strokeStyle = style;
    ctx.stroke();
  };
  const line = (a: number) => duo(withAlpha(LOOK_RGB.web, a), a);
  if (over) {
    for (let i = 0; i < 3; i++) {
      const u = r(), a = edgeAt(outline, u), b = edgeAt(outline, u + 0.35 + r() * 0.2), m = centreOf(outline);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(m.x + (r() - 0.5) * d.cell * 2, m.y + (r() - 0.5) * d.cell * 2, b.x, b.y);
      line(0.22);
    }
    return;
  }
  const m = centreOf(outline);
  spokes.forEach((u, i) => {
    const e = edgeAt(outline, u);
    const g = ctx.createLinearGradient(m.x, m.y, e.x, e.y);
    const shine = 1 + 0.2 * Math.sin(t * 1.1 + i);
    g.addColorStop(0, withAlpha(LOOK_RGB.web, 0.05));
    g.addColorStop(1, withAlpha(LOOK_RGB.web, 0.45 * shine));
    ctx.beginPath();
    ctx.moveTo(m.x, m.y);
    ctx.lineTo(e.x, e.y);
    duo(g, 0.3);
  });
  [[0.05, 0.45], [0.2, 0.34], [0.37, 0.2], [0.57, 0.1]].forEach(([depth, alpha], ring) => {
    ctx.beginPath();
    spokes.forEach((u, i) => {
      const next = spokes[(i + 1) % spokes.length] + (i === spokes.length - 1 ? 1 : 0);
      const a = inward(outline, u, depth), b = inward(outline, next, depth), sag = inward(outline, (u + next) / 2, depth + 0.07);
      ctx.moveTo(a.x, a.y);
      ctx.quadraticCurveTo(sag.x, sag.y, b.x, b.y);
    });
    line(alpha * (1 + 0.15 * Math.sin(t * 0.9 + ring)));
  });
}

function vines(d: LookDraw) {
  const { ctx, outline, cell, t } = d;
  const r = rng(hashId(d.seed));
  const n = Math.min(120, Math.round(sizeOf(outline) / cell) * 9);
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const u = (i + r()) / n, deep = 0.18 + r() * 0.3, sway = Math.sin(t * 0.7 + r() * TAU) * cell * 0.14;
    const a = edgeAt(outline, u), b = inward(outline, u + 0.04, deep), k = inward(outline, u - 0.03, deep * 0.6);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(k.x + sway, k.y - sway, b.x + sway, b.y + sway);
    ctx.lineWidth = cell * 0.09;
    ctx.strokeStyle = withAlpha('40 82 34', 0.9);
    ctx.stroke();
    ctx.lineWidth = cell * 0.03;
    ctx.strokeStyle = withAlpha(LOOK_RGB.entangle, 0.9);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(b.x + sway, b.y + sway, cell * 0.13, cell * 0.06, r() * TAU, 0, TAU);
    ctx.fillStyle = withAlpha(LOOK_RGB.entangle, 0.85);
    ctx.fill();
  }
}

type ThornSpot = { x: number; y: number; depth: number; turn: number };
const spotsKept = new Map<string, ThornSpot[]>();

/**
 * Where the thorn twigs of an area grow: none closer to another than about a cane's length, most near the edge. The last few are
 * kept by outline, square and seed: they are asked for every frame.
 */
export function thornSpots(outline: AreaOutline, cell: number, seed: string): ThornSpot[] {
  const key = `${JSON.stringify(outline)}|${cell}|${seed}`;
  const had = spotsKept.get(key);
  if (had) return had;
  const r = rng(hashId(seed));
  const n = Math.min(160, Math.round((sizeOf(outline) / cell) ** 2 * 4));
  const spots: ThornSpot[] = [];
  for (let i = 0; i < n * 2 && spots.length < n; i++) {
    const depth = 0.08 + r() ** 3 * 0.45, p = inward(outline, r(), depth), turn = r() * TAU;
    if (spots.every((o) => Math.hypot(o.x - p.x, o.y - p.y) >= cell * 0.56)) spots.push({ x: p.x, y: p.y, depth, turn });
  }
  spotsKept.set(key, spots);
  if (spotsKept.size > 8) spotsKept.delete(spotsKept.keys().next().value!);
  return spots;
}

/** Thorn twigs: a bent stem with three hooked spikes, turned each its own way. */
function thorns(d: LookDraw) {
  const { ctx, outline, cell } = d;
  ctx.save();
  traceArea(ctx, outline);
  ctx.clip();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const { x, y, depth, turn } of thornSpots(outline, cell, d.seed)) {
    const ux = Math.cos(turn), uy = Math.sin(turn), s = cell * 0.3, a = 1 - depth * 0.5;
    // `along` the cane and `off` to its side, in map pixels.
    const at = (along: number, off: number) => [x + ux * along - uy * off, y + uy * along + ux * off] as const;
    // An S-shaped cane with small hooks on alternate sides: a bramble, not a footprint.
    ctx.beginPath();
    ctx.moveTo(...at(-s, 0));
    ctx.bezierCurveTo(...at(-s * 0.35, s * 0.7), ...at(s * 0.35, -s * 0.7), ...at(s, 0));
    ctx.lineWidth = cell * 0.065;
    ctx.strokeStyle = withAlpha('20 18 10', 0.85 * a);
    ctx.stroke();
    ctx.lineWidth = cell * 0.028;
    ctx.strokeStyle = withAlpha(LOOK_RGB.spikeGrowth, 0.95 * a);
    ctx.stroke();
    ctx.beginPath();
    for (const [k, side] of [[0.12, 1], [0.3, -1], [0.5, 1], [0.7, -1], [0.88, 1]]) {
      // The point of the cane at `k` and its direction there; the thorn leans along it and tapers from there.
      const q = 1 - k;
      const along = s * (-q * q * q - 3 * q * q * k * 0.35 + 3 * q * k * k * 0.35 + k * k * k);
      const off = s * 0.7 * (3 * q * q * k - 3 * q * k * k);
      const da = s * (3 * q * q * 0.65 + 6 * q * k * 0.7 + 3 * k * k * 0.65);
      const dn = s * 0.7 * (3 * q * q - 12 * q * k + 3 * k * k);
      const len = Math.hypot(da, dn), ta = da / len, tn = dn / len, w = cell * 0.022, out = cell * 0.12;
      ctx.moveTo(...at(along - ta * w, off - tn * w));
      ctx.lineTo(...at(along + (-tn * side + ta * 0.6) * out, off + (ta * side + tn * 0.6) * out));
      ctx.lineTo(...at(along + ta * w, off + tn * w));
      ctx.closePath();
    }
    ctx.lineWidth = cell * 0.022;
    ctx.strokeStyle = withAlpha('20 18 10', 0.85 * a);
    ctx.stroke();
    ctx.fillStyle = withAlpha(LOOK_RGB.spikeGrowth, 0.95 * a);
    ctx.fill();
  }
  ctx.restore();
}

function puddles(d: LookDraw) {
  const { ctx, outline, cell, t } = d;
  const r = rng(hashId(d.seed));
  for (let i = 0; i < 26; i++) {
    const depth = r() * r() * 0.8, p = inward(outline, r(), 0.08 + depth), rx = cell * (0.25 + r() * 0.35), ry = rx * (0.5 + r() * 0.3), turn = r() * TAU;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, rx, ry, turn, 0, TAU);
    ctx.fillStyle = withAlpha('48 38 16', 0.4 * (1 - depth * 0.7));
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, rx * 0.65, ry * 0.6, turn, 3.6, 4.8);
    ctx.lineWidth = cell * 0.035;
    ctx.strokeStyle = withAlpha('255 240 190', (0.35 + 0.2 * Math.sin(t * 0.8 + i)) * (1 - depth * 0.7));
    ctx.stroke();
  }
}

/** The smoke over a Darkness, as the approved picture has it: painted once, then only turned (no gradient per frame). */
let smoke: HTMLCanvasElement | null | undefined;
function smokeLayer(): HTMLCanvasElement | null {
  if (smoke !== undefined) return smoke;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  if (!ctx) return (smoke = null);
  // The picture's own puffs: 15 ft of radius, three squares of 5 ft.
  puffs({ ctx, outline: { kind: 'circle', centre: { x: 128, y: 128 }, radius: 128 }, look: 'darkness', rgb: LOOK_RGB.darkness, t: 0, cell: 128 / 3, zoom: 1, seed: 'darkness' }, '0 0 0', 44, 0.45, 0.9);
  return (smoke = c);
}

/**
 * Darkness: a dark core and calm rings, each a shade lighter towards the edge (the approved picture), breathing slightly, under
 * faint streaks that turn slowly and hide the steps. One gradient with hard stops, so the area is filled once.
 */
function bands(d: LookDraw) {
  const { ctx, outline, rgb, t } = d;
  const m = centreOf(outline);
  const rings = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, sizeOf(outline));
  let from = 0, colour = 'rgba(0, 0, 0, 0.14)';
  [[0.56, 0.028], [0.71, 0.07], [0.83, 0.14], [0.92, 0.22]].forEach(([at, alpha], i) => {
    const to = at + 0.006 * Math.sin(t * 0.8 - i);
    // Each step runs over a short way: a hard one reads as a disc on a disc.
    rings.addColorStop(from ? from + 0.012 : 0, colour);
    rings.addColorStop(to - 0.012, colour);
    from = to;
    colour = withAlpha(rgb, alpha);
  });
  rings.addColorStop(from + 0.012, colour);
  rings.addColorStop(1, colour);
  traceArea(ctx, outline);
  ctx.fillStyle = rings;
  ctx.fill();
  const layer = smokeLayer();
  if (!layer) return;
  // Over the whole shape: a line or a cone reaches further than the radius of its rings.
  const b = areaBounds(outline);
  const r = Math.max(b.maxX - b.minX, b.maxY - b.minY) / 2;
  ctx.save();
  ctx.translate(m.x, m.y);
  ctx.rotate(t * 0.03);
  ctx.globalAlpha = 0.55;
  ctx.drawImage(layer, -r, -r, r * 2, r * 2);
  ctx.restore();
}

/**
 * What a player is shown where nothing can be seen through: the ground painted over. Under the tokens,
 * so whatever the viewer is sent stands on it as before.
 */
export function drawBlind(d: LookDraw, dark: boolean) {
  clipped(d.ctx, d.outline, () => {
    traceArea(d.ctx, d.outline);
    d.ctx.fillStyle = dark ? 'rgb(5, 3, 10)' : 'rgb(128, 134, 143)';
    d.ctx.fill();
    if (dark) bands(d);
    else puffs(d, '222 226 232', 50, 0.5, 0.95);
  });
}

/** A look's ground: its rim and marks, under the tokens. An area with no look of its own gets the rim alone. */
export function drawGround(d: LookDraw) {
  const { ctx, outline, look, rgb, cell, t, zoom } = d;
  const m = centreOf(outline), size = sizeOf(outline);
  if (look === 'darkness') {
    clipped(ctx, outline, () => {
      traceArea(ctx, outline);
      ctx.fillStyle = 'rgba(6, 3, 14, 0.58)';
      ctx.fill();
      bands(d);
    });
    return;
  }
  if (look !== 'wallOfFire') {
    drawRim(ctx, outline, look === 'grease' || look === 'spikeGrowth' ? '110 96 48' : rgb, cell, look === 'silence' ? 0.6 : look === 'web' || look === 'moonbeam' ? 0.35 : 1);
  }
  if (look === null) return;
  clipped(ctx, outline, () => {
    if (look === 'web') strands(d, false);
    if (look === 'entangle') vines(d);
    if (look === 'spikeGrowth') thorns(d);
    if (look === 'grease') puddles(d);
    if (look === 'wallOfFire') flames(d);
    if (look === 'fogCloud') puffs(d, rgb, 46, 0.34, 0.75);
    if (look === 'spiritGuardians') puffs(d, rgb, 16, 0.16, 0.3);
    if (look === 'moonbeam') {
      const g = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, size);
      g.addColorStop(0, withAlpha('235 242 255', 0.5 + 0.05 * Math.sin(t * 1.3)));
      g.addColorStop(0.35, withAlpha(rgb, 0.16));
      g.addColorStop(0.75, withAlpha(rgb, 0.1));
      g.addColorStop(1, withAlpha(rgb, 0.45));
      ctx.fillStyle = g;
      ctx.fillRect(m.x - size, m.y - size, size * 2, size * 2);
    }
    if (look === 'silence') {
      [[0.93, 0.5], [0.8, 0.32], [0.64, 0.18], [0.45, 0.09]].forEach(([at, a], i) => {
        ctx.beginPath();
        ctx.arc(m.x, m.y, size * (at + 0.015 * Math.sin(t * 0.8 - i)), 0, TAU);
        ctx.lineWidth = 1.5 / zoom;
        ctx.strokeStyle = withAlpha(rgb, a);
        ctx.stroke();
      });
    }
  });
}

/** The few light wisps over the tokens. */
export function drawWisps(d: LookDraw) {
  const { ctx, outline, look, rgb, cell, t, zoom } = d;
  if (look !== 'web' && look !== 'fogCloud' && look !== 'moonbeam' && look !== 'spiritGuardians' && look !== 'wallOfFire') return;
  const m = centreOf(outline), size = sizeOf(outline);
  clipped(ctx, outline, () => {
    if (look === 'web') strands(d, true);
    if (look === 'fogCloud') puffs({ ...d, seed: `${d.seed}-over` }, rgb, 5, 0.12, 0.9);
    if (look === 'moonbeam') {
      // The shaft of light: thin upright streaks drifting across, and motes rising in them.
      const r = rng(hashId(d.seed));
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 9; i++) {
        const x = m.x + (((r() + t * 0.025) % 1) * 2 - 1) * size, wide = cell * (0.05 + r() * 0.12);
        const g = ctx.createLinearGradient(0, m.y - size, 0, m.y + size);
        g.addColorStop(0, withAlpha(rgb, 0));
        // Stronger than the proposal's: the overlay is a canvas of its own, so it adds no light to the map under it.
        g.addColorStop(0.75, withAlpha(rgb, 0.34));
        g.addColorStop(1, withAlpha(rgb, 0.07));
        ctx.fillStyle = g;
        ctx.fillRect(x - wide / 2, m.y - size, wide, size * 2);
      }
      for (let i = 0; i < 14; i++) {
        const up = (r() + t * (0.05 + r() * 0.07)) % 1;
        soft(ctx, m.x + (r() * 2 - 1) * size * 0.85, m.y + size - up * size * 2, cell * 0.09, '255 255 255', 0.95 * Math.sin(up * Math.PI));
      }
    }
    if (look === 'spiritGuardians') {
      const r = rng(hashId(d.seed));
      for (let i = 0; i < 12; i++) {
        const at = size * (0.72 + r() * 0.22), a = r() * TAU + t * (0.35 + r() * 0.25);
        ctx.beginPath();
        ctx.arc(m.x, m.y, at, a - 0.34, a);
        ctx.lineWidth = 2 / zoom;
        ctx.strokeStyle = withAlpha(rgb, 0.4);
        ctx.stroke();
        const x = m.x + Math.cos(a) * at, y = m.y + Math.sin(a) * at;
        soft(ctx, x, y, cell * 0.24, rgb, 0.65);
        soft(ctx, x, y, cell * 0.07, '255 250 225', 1);
      }
    }
    if (look === 'wallOfFire') {
      const r = rng(hashId(`${d.seed}-sparks`));
      const b = areaBounds(outline);
      for (let i = 0; i < 24; i++) {
        const up = (r() + t * (0.3 + r() * 0.3)) % 1;
        soft(ctx, b.minX + r() * (b.maxX - b.minX), b.maxY - up * (b.maxY - b.minY), cell * 0.05, '254 215 170', 0.9 * (1 - up));
      }
    }
  });
}

/** A convex polygon with every side moved `d` inwards: the corners where the moved sides meet. */
export function inset(pts: Pt[], d: number): Pt[] {
  const n = pts.length;
  const m = { x: pts.reduce((sum, p) => sum + p.x, 0) / n, y: pts.reduce((sum, p) => sum + p.y, 0) / n };
  // Each side as nx*x + ny*y = c, its normal pointing inwards.
  const sides = pts.map((a, i) => {
    const b = pts[(i + 1) % n];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    let nx = (a.y - b.y) / len, ny = (b.x - a.x) / len;
    if ((m.x - a.x) * nx + (m.y - a.y) * ny < 0) [nx, ny] = [-nx, -ny];
    return { nx, ny, c: nx * a.x + ny * a.y + d };
  });
  return sides.map((e, i) => {
    const f = sides[(i + n - 1) % n];
    const det = f.nx * e.ny - f.ny * e.nx;
    if (Math.abs(det) < 1e-6) return { x: pts[i].x + e.nx * d, y: pts[i].y + e.ny * d };
    return { x: (f.c * e.ny - f.ny * e.c) / det, y: (f.nx * e.c - f.c * e.nx) / det };
  });
}

/** How far the middle of a convex polygon is from its nearest side. */
function depth(pts: Pt[], m: Pt): number {
  return Math.min(...pts.map((a, i) => {
    const b = pts[(i + 1) % pts.length];
    return Math.abs((b.x - a.x) * (a.y - m.y) - (a.x - m.x) * (b.y - a.y)) / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
  }));
}

/**
 * Calm the middle of an element's effect already drawn on `ctx` (nothing else may lie beneath it),
 * so the colour stays at the edge: a circle by one radial gradient, a shape with corners by twenty
 * copies of itself, each inset a little further from every side (fewer would show as bands).
 */
export function clearMiddle(ctx: CanvasRenderingContext2D, outline: AreaOutline) {
  const m = centreOf(outline);
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  if (outline.kind === 'circle') {
    const g = ctx.createRadialGradient(m.x, m.y, 0, m.x, m.y, outline.radius);
    for (const [at, a] of [[0, 0.66], [0.4, 0.63], [0.55, 0.5], [0.7, 0.33], [0.82, 0.16], [0.94, 0]]) g.addColorStop(at, `rgba(0, 0, 0, ${a})`);
    ctx.fillStyle = g;
    traceArea(ctx, outline);
    ctx.fill();
  } else {
    const pts = corners(outline), r = depth(pts, m);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.1)';
    for (let i = 0; i < 20; i++) {
      traceArea(ctx, { kind: 'polygon', points: inset(pts, r * (0.1 + i * 0.03)) });
      ctx.fill();
    }
  }
  ctx.restore();
}

const easeOut = (x: number) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 4;

/**
 * The burst of an instant spell, `age` seconds after it was cast from `origin`: lightning runs as a jagged bolt
 * from the origin to the far end, every other element swells out from it. `strength` is lower above the tokens.
 */
export function drawBurst(d: LookDraw, origin: Pt, age: number, strength: number, element: string) {
  const { ctx, outline, rgb, cell, zoom, t } = d;
  if (age < 0 || age >= BURST) return;
  const fade = 1 - easeOut((age - 0.4) / 0.4);
  const b = areaBounds(outline);
  clipped(ctx, outline, () => {
    if (element !== 'lightning') {
      const fire = element === 'fire';
      const reach = Math.max(origin.x - b.minX, b.maxX - origin.x, origin.y - b.minY, b.maxY - origin.y) * easeOut(age / 0.45) + cell * 0.3;
      const g = ctx.createRadialGradient(origin.x, origin.y, 0, origin.x, origin.y, reach);
      g.addColorStop(0, withAlpha(fire ? '255 226 140' : '255 255 255', strength * fade * (1 - easeOut(age / 0.8) * 0.35)));
      g.addColorStop(0.55, withAlpha(fire ? '251 146 60' : rgb, 0.75 * strength * fade));
      g.addColorStop(0.9, withAlpha(fire ? '220 60 16' : rgb, 0.8 * strength * fade));
      g.addColorStop(1, withAlpha(fire ? '220 60 16' : rgb, 0));
      ctx.fillStyle = g;
      ctx.fillRect(origin.x - reach, origin.y - reach, reach * 2, reach * 2);
      puffs({ ...d, seed: `${d.seed}-burst`, t: t * 3 }, fire ? '255 170 70' : rgb, 26, 0.5 * strength * fade, 0.5 * easeOut(age / 0.45));
      return;
    }
    // Redrawn ten times a second.
    const end = farthest(outline, origin);
    const r = rng(hashId(`${d.seed}-${Math.floor(age * 10)}`));
    const shown = easeOut(age / 0.15);
    ctx.beginPath();
    ctx.moveTo(origin.x, origin.y);
    for (let i = 1; i <= 14; i++) {
      const k = (i / 14) * shown;
      ctx.lineTo(origin.x + (end.x - origin.x) * k + (r() - 0.5) * cell * 0.7, origin.y + (end.y - origin.y) * k + (r() - 0.5) * cell * 0.7);
    }
    ctx.lineJoin = 'round';
    for (const [w, colour, a] of [[14, rgb, 0.35], [5, rgb, 0.8], [2, '255 255 255', 1]] as const) {
      ctx.lineWidth = w / zoom;
      ctx.strokeStyle = withAlpha(colour, a * strength * fade);
      ctx.stroke();
    }
  });
}

/** The point of the outline farthest along from `from`: where a bolt ends. A line's far end is the middle of its far side. */
export function farthest(outline: AreaOutline, from: Pt): Pt {
  const c = centreOf(outline);
  const dx = c.x - from.x, dy = c.y - from.y, len = Math.hypot(dx, dy);
  if (len < 1) return edgeAt(outline, 0.375);
  const b = areaBounds(outline);
  const reach = outline.kind === 'sector' ? outline.radius : outline.kind === 'circle' ? outline.radius : Math.min(len * 2, Math.hypot(b.maxX - b.minX, b.maxY - b.minY));
  return { x: from.x + (dx / len) * reach, y: from.y + (dy / len) * reach };
}
