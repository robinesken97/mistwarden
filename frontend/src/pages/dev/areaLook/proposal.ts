// Dev only (nacht/briefs/5l): the proposed look of spell areas, not used by the app.
// The same shape as the app's drawing functions (ctx, outline, time), so the chosen one can move over.
// Ground is drawn UNDER the tokens, `over` above them: only a few light wisps (opaque only where sight is blocked).
import { areaBounds, traceArea, type AreaOutline, type Pt } from '@/utils/areaGeometry';
import { hashId, rng } from '@/components/campaign/map/layers/areaFx';

export type Look = 'fire' | 'lightning' | 'web' | 'moonbeam' | 'darkness' | 'fogCloud' | 'spiritGuardians'
  | 'wallOfFire' | 'entangle' | 'silence' | 'grease' | 'spikeGrowth';

export const COLOUR: Record<Look, string> = {
  fire: '249 115 22', lightning: '125 180 255', web: '232 232 222', moonbeam: '196 214 255', darkness: '146 126 204',
  fogCloud: '214 219 226', spiritGuardians: '250 204 21', wallOfFire: '249 115 22', entangle: '126 190 92',
  silence: '166 182 214', grease: '196 170 96', spikeGrowth: '190 184 128',
};

export interface Draw { ctx: CanvasRenderingContext2D; outline: AreaOutline; look: Look; t: number; cell: number; zoom: number; seed: string }

const c = (rgb: string, a: number) => `rgba(${rgb.split(' ').join(', ')}, ${Math.max(0, Math.min(1, a))})`;
const TAU = Math.PI * 2;

const centreOf = (o: AreaOutline): Pt => o.kind === 'polygon'
  ? { x: o.points.reduce((s, p) => s + p.x, 0) / o.points.length, y: o.points.reduce((s, p) => s + p.y, 0) / o.points.length }
  : o.centre;

/** The point a share `u` of the way round the edge. A sector is treated as its circle (no cone in these pictures). */
function edgeAt(o: AreaOutline, u: number): Pt {
  if (o.kind !== 'polygon') return { x: o.centre.x + Math.cos(u * TAU) * o.radius, y: o.centre.y + Math.sin(u * TAU) * o.radius };
  const sides = o.points.map((a, i) => {
    const b = o.points[(i + 1) % o.points.length];
    return { a, b, len: Math.hypot(b.x - a.x, b.y - a.y) };
  });
  let at = ((u % 1) + 1) % 1 * sides.reduce((s, side) => s + side.len, 0);
  for (const { a, b, len } of sides) {
    if (at <= len) return { x: a.x + ((b.x - a.x) * at) / len, y: a.y + ((b.y - a.y) * at) / len };
    at -= len;
  }
  return o.points[0];
}

/** From the edge (`d` 0) towards the middle (`d` 1). */
function inward(o: AreaOutline, u: number, d: number): Pt {
  const e = edgeAt(o, u), m = centreOf(o);
  return { x: e.x + (m.x - e.x) * d, y: e.y + (m.y - e.y) * d };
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
  g.addColorStop(0, c(rgb, a));
  g.addColorStop(1, c(rgb, 0));
  ctx.fillStyle = g;
  ctx.fillRect(x - r, y - r, r * 2, r * 2);
}

/** Colour strongest along the edge, the middle left nearly clear. Works for every shape. */
function rim(ctx: CanvasRenderingContext2D, outline: AreaOutline, rgb: string, cell: number, strength = 1) {
  clipped(ctx, outline, () => {
    traceArea(ctx, outline);
    ctx.fillStyle = c(rgb, 0.05 * strength);
    ctx.fill();
    for (const w of [1.3, 0.85, 0.5, 0.25]) {
      ctx.lineWidth = w * cell * 2;
      ctx.strokeStyle = c(rgb, 0.075 * strength);
      ctx.stroke();
    }
  });
}

/** The rule itself: the exact shape, one thin crisp line on a dark hairline, readable on light and dark maps. */
export function edge(ctx: CanvasRenderingContext2D, outline: AreaOutline, rgb: string, zoom: number, alpha = 1) {
  ctx.save();
  traceArea(ctx, outline);
  ctx.lineWidth = 4 / zoom;
  ctx.strokeStyle = c('0 0 0', 0.45 * alpha);
  ctx.stroke();
  ctx.lineWidth = 2 / zoom;
  ctx.strokeStyle = c(rgb, 0.95 * alpha);
  ctx.stroke();
  ctx.restore();
}

const sizeOf = (o: AreaOutline) => {
  const b = areaBounds(o);
  return Math.min(b.maxX - b.minX, b.maxY - b.minY) / 2;
};

/** Puffs of cloud or smoke, most near the edge, drifting slowly. */
function puffs(d: Draw, rgb: string, count: number, alpha: number, deep: number) {
  const r = rng(hashId(d.seed));
  for (let i = 0; i < count; i++) {
    const u = r(), depth = r() * r() * deep, size = (0.55 + r() * 0.75) * d.cell, phase = r() * TAU;
    const p = inward(d.outline, u + 0.006 * Math.sin(d.t * 0.35 + phase), depth);
    soft(d.ctx, p.x + Math.sin(d.t * 0.5 + phase) * d.cell * 0.12, p.y + Math.cos(d.t * 0.4 + phase) * d.cell * 0.12, size, rgb, alpha);
  }
}

function flames(d: Draw) {
  const { ctx, cell, t } = d;
  const b = areaBounds(d.outline);
  const wide = b.maxX - b.minX >= b.maxY - b.minY;
  const long = wide ? b.maxX - b.minX : b.maxY - b.minY;
  const short = wide ? b.maxY - b.minY : b.maxX - b.minX;
  const r = rng(hashId(d.seed));
  for (let i = 0; i < (long / cell) * 5; i++) {
    const along = r() * long, across = (0.25 + r() * 0.5) * short, phase = r() * TAU, speed = 1.6 + r() * 1.4;
    const beat = 0.5 + 0.5 * Math.sin(t * speed + phase);
    const x = wide ? b.minX + along : b.minX + across;
    const y = (wide ? b.minY + across : b.minY + along) - beat * cell * 0.12;
    soft(ctx, x, y, cell * (0.28 + 0.22 * beat), '234 88 12', 0.5);
    soft(ctx, x, y, cell * (0.1 + 0.1 * beat), '253 224 71', 0.6);
  }
}

function strands(d: Draw, over: boolean) {
  const { ctx, outline, t, zoom } = d;
  const r = rng(hashId(d.seed));
  const spokes = Array.from({ length: 16 }, (_, i) => (i + 0.3 * r()) / 16);
  // A dark hem under each light strand, so it reads on a pale floor too.
  const duo = (style: string | CanvasGradient, a: number) => {
    ctx.lineWidth = 2.6 / zoom;
    ctx.strokeStyle = c('20 18 24', a * 0.6);
    ctx.stroke();
    ctx.lineWidth = 1.2 / zoom;
    ctx.strokeStyle = style;
    ctx.stroke();
  };
  const line = (a: number) => duo(c(COLOUR.web, a), a);
  if (over) {
    // Three slack threads across whatever stands inside.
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
    g.addColorStop(0, c(COLOUR.web, 0.05));
    g.addColorStop(1, c(COLOUR.web, 0.45 * shine));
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

function vines(d: Draw) {
  const { ctx, outline, cell, t } = d;
  const r = rng(hashId(d.seed));
  const n = Math.round(sizeOf(outline) / cell) * 9;
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const u = (i + r()) / n, deep = 0.18 + r() * 0.3, sway = Math.sin(t * 0.7 + r() * TAU) * cell * 0.14;
    const a = edgeAt(outline, u), b = inward(outline, u + 0.04, deep), k = inward(outline, u - 0.03, deep * 0.6);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.quadraticCurveTo(k.x + sway, k.y - sway, b.x + sway, b.y + sway);
    ctx.lineWidth = cell * 0.09;
    ctx.strokeStyle = c('40 82 34', 0.9);
    ctx.stroke();
    ctx.lineWidth = cell * 0.03;
    ctx.strokeStyle = c(COLOUR.entangle, 0.9);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(b.x + sway, b.y + sway, cell * 0.13, cell * 0.06, r() * TAU, 0, TAU);
    ctx.fillStyle = c(COLOUR.entangle, 0.85);
    ctx.fill();
  }
}

function thorns(d: Draw) {
  const { ctx, outline, cell } = d;
  const r = rng(hashId(d.seed));
  const n = Math.round((sizeOf(outline) / cell) ** 2 * 9);
  for (let i = 0; i < n; i++) {
    const depth = r() * r(), p = inward(outline, r(), depth), s = cell * (0.1 + r() * 0.08), a = r() * TAU;
    ctx.beginPath();
    for (let k = 0; k < 3; k++) {
      const tip = a + (k * TAU) / 3;
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + Math.cos(tip) * s, p.y + Math.sin(tip) * s);
    }
    ctx.lineCap = 'round';
    ctx.lineWidth = cell * 0.075;
    ctx.strokeStyle = c('20 18 10', 0.8 * (1 - depth * 0.6));
    ctx.stroke();
    ctx.lineWidth = cell * 0.028;
    ctx.strokeStyle = c(COLOUR.spikeGrowth, 0.95 * (1 - depth * 0.6));
    ctx.stroke();
  }
}

function puddles(d: Draw) {
  const { ctx, outline, cell, t } = d;
  const r = rng(hashId(d.seed));
  for (let i = 0; i < 26; i++) {
    const depth = r() * r() * 0.8, p = inward(outline, r(), 0.08 + depth), rx = cell * (0.25 + r() * 0.35), ry = rx * (0.5 + r() * 0.3), turn = r() * TAU;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, rx, ry, turn, 0, TAU);
    ctx.fillStyle = c('48 38 16', 0.4 * (1 - depth * 0.7));
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, rx * 0.65, ry * 0.6, turn, 3.6, 4.8);
    ctx.lineWidth = cell * 0.035;
    ctx.strokeStyle = c('255 240 190', (0.35 + 0.2 * Math.sin(t * 0.8 + i)) * (1 - depth * 0.7));
    ctx.stroke();
  }
}

/** The ground part: under the tokens. `player` only matters where sight is blocked (see drawOver). */
export function drawGround(d: Draw) {
  const { ctx, outline, look, cell, t, zoom } = d;
  const rgb = COLOUR[look];
  const m = centreOf(outline), size = sizeOf(outline);
  if (look === 'darkness') {
    clipped(ctx, outline, () => {
      traceArea(ctx, outline);
      ctx.fillStyle = c('6 3 14', 0.64);
      ctx.fill();
      puffs(d, '0 0 0', 44, 0.45, 0.9);
      rim(ctx, outline, rgb, cell, 0.7);
    });
  } else {
    if (look !== 'wallOfFire') rim(ctx, outline, look === 'grease' || look === 'spikeGrowth' ? '110 96 48' : rgb, cell, look === 'silence' ? 0.6 : look === 'web' || look === 'moonbeam' ? 0.35 : 1);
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
        g.addColorStop(0, c('235 242 255', 0.5 + 0.05 * Math.sin(t * 1.3)));
        g.addColorStop(0.35, c(rgb, 0.16));
        g.addColorStop(0.75, c(rgb, 0.1));
        g.addColorStop(1, c(rgb, 0.45));
        ctx.fillStyle = g;
        ctx.fillRect(m.x - size, m.y - size, size * 2, size * 2);
      }
      if (look === 'silence') {
        [[0.93, 0.5], [0.8, 0.32], [0.64, 0.18], [0.45, 0.09]].forEach(([at, a], i) => {
          ctx.beginPath();
          ctx.arc(m.x, m.y, size * (at + 0.015 * Math.sin(t * 0.8 - i)), 0, TAU);
          ctx.lineWidth = 1.5 / zoom;
          ctx.strokeStyle = c(rgb, a);
          ctx.stroke();
        });
      }
    });
  }
  edge(ctx, outline, rgb, zoom);
}

/** Above the tokens: a few light wisps; for a player, what blocks sight hides them. */
export function drawOver(d: Draw, player: boolean) {
  const { ctx, outline, look, cell, t, zoom } = d;
  const rgb = COLOUR[look];
  const m = centreOf(outline), size = sizeOf(outline);
  if (player && (look === 'darkness' || look === 'fogCloud')) {
    clipped(ctx, outline, () => {
      traceArea(ctx, outline);
      ctx.fillStyle = look === 'darkness' ? 'rgb(5, 3, 10)' : 'rgb(128, 134, 143)';
      ctx.fill();
      puffs(d, look === 'darkness' ? '40 30 70' : '222 226 232', 50, look === 'darkness' ? 0.3 : 0.5, 0.95);
    });
    edge(ctx, outline, rgb, zoom);
    return;
  }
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
        g.addColorStop(0, c(rgb, 0));
        g.addColorStop(0.75, c(rgb, 0.2));
        g.addColorStop(1, c(rgb, 0.04));
        ctx.fillStyle = g;
        ctx.fillRect(x - wide / 2, m.y - size, wide, size * 2);
      }
      for (let i = 0; i < 14; i++) {
        const up = (r() + t * (0.05 + r() * 0.07)) % 1;
        soft(ctx, m.x + (r() * 2 - 1) * size * 0.85, m.y + size - up * size * 2, cell * 0.07, '255 255 255', 0.75 * Math.sin(up * Math.PI));
      }
    }
    if (look === 'spiritGuardians') {
      const r = rng(hashId(d.seed));
      for (let i = 0; i < 12; i++) {
        const at = size * (0.72 + r() * 0.22), a = r() * TAU + t * (0.35 + r() * 0.25);
        ctx.beginPath();
        ctx.arc(m.x, m.y, at, a - 0.34, a);
        ctx.lineWidth = 2 / zoom;
        ctx.strokeStyle = c(rgb, 0.4);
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

/** How long a just-cast instant spell bursts, in seconds. */
export const BURST = 0.8;

const easeOut = (x: number) => 1 - (1 - Math.min(1, Math.max(0, x))) ** 4;

/** The burst of an instant spell, `age` seconds after it was cast from `origin`. `strength` is lower above the tokens. */
export function drawBurst(d: Draw, origin: Pt, age: number, strength: number) {
  const { ctx, outline, look, cell, zoom, t } = d;
  if (age < 0 || age >= BURST) return;
  const fade = 1 - easeOut((age - 0.4) / 0.4);
  const b = areaBounds(outline);
  clipped(ctx, outline, () => {
    if (look === 'fire') {
      const reach = Math.max(origin.x - b.minX, b.maxX - origin.x) * easeOut(age / 0.45) + cell * 0.3;
      const g = ctx.createRadialGradient(origin.x, origin.y, 0, origin.x, origin.y, reach);
      g.addColorStop(0, c('255 226 140', strength * fade * (1 - easeOut(age / 0.8) * 0.35)));
      g.addColorStop(0.55, c('251 146 60', 0.75 * strength * fade));
      g.addColorStop(0.9, c('220 60 16', 0.8 * strength * fade));
      g.addColorStop(1, c('220 60 16', 0));
      ctx.fillStyle = g;
      ctx.fillRect(origin.x - reach, origin.y - reach, reach * 2, reach * 2);
      puffs({ ...d, seed: `${d.seed}-burst`, t: t * 3 }, '255 170 70', 26, 0.5 * strength * fade, 0.5 * easeOut(age / 0.45));
    } else {
      // A jagged bolt from the caster to the far end, redrawn ten times a second.
      const far = edgeAt(outline, 0.375);
      const end = { x: origin.x + (far.x - origin.x), y: origin.y + (far.y - origin.y) };
      const r = rng(hashId(`${d.seed}-${Math.floor(age * 10)}`));
      const shown = easeOut(age / 0.15);
      ctx.beginPath();
      ctx.moveTo(origin.x, origin.y);
      for (let i = 1; i <= 14; i++) {
        const k = (i / 14) * shown;
        ctx.lineTo(origin.x + (end.x - origin.x) * k + (r() - 0.5) * cell * 0.7, origin.y + (end.y - origin.y) * k + (r() - 0.5) * cell * 0.7);
      }
      ctx.lineJoin = 'round';
      for (const [w, rgb, a] of [[14, COLOUR.lightning, 0.35], [5, COLOUR.lightning, 0.8], [2, '255 255 255', 1]] as const) {
        ctx.lineWidth = w / zoom;
        ctx.strokeStyle = c(rgb, a * strength * fade);
        ctx.stroke();
      }
    }
  });
}
