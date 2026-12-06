// ============================================
// The numbers behind a spell area's effect, with no canvas: the seeded
// noise, each element's colour ramp and body, the geometry of an area as a
// small grid of pixels, where its particles are at a moment, and the time
// budget that steps the effects down on a slow device.
//
// Everything comes from the area's id and the time, never Math.random, so
// every screen and every reload draws the same area the same way, and the
// still picture is the same picture each time it is made.
// The canvas side is drawAreaFx.ts.
// ============================================

/** The approved design's body buffer: 112 px across 6 squares. Its formulas count in these pixels. */
export const DESIGN_PX = 112 / 6;
/** Buffer pixels per square at full resolution, and the longest side a body buffer may have. */
export const BODY_PX = 19;
export const BODY_MAX_SIDE = 160;
/** How far in from the edge, in squares, the inner glow and the frost reach their full depth. */
export const EDGE_SQUARES = 0.6;
/** The moment the still picture shows, in seconds. */
export const STILL_T = 1;
/** The boost on placement lasts this long, in seconds. */
export const BURST_S = 1.5;

const clamp = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** A 32-bit hash of an area's id (FNV-1a), the seed of everything about it. */
export function hashId(id: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A seeded generator of numbers in 0..1 (mulberry32, as in the design). */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A generator for one thing of an area: its seed, which kind of thing (`a`) and which one (`b`). */
export const rngFor = (seed: number, a: number, b = 0) =>
  rng(seed ^ Math.imul(a + 1, 0x9e3779b1) ^ Math.imul((b | 0) + 1, 0x85ebca77));

// ── Noise: one tileable fBm value noise, 256 × 256, made once per page ──

const NS = 256;
let N: Float32Array | null = null;

function noiseTable(): Float32Array {
  if (N) return N;
  const out = new Float32Array(NS * NS);
  const r = rng(7);
  let amp = 1;
  for (const p of [4, 8, 16, 32, 64]) {
    const g = Float32Array.from({ length: p * p }, r);
    const cell = NS / p;
    for (let y = 0; y < NS; y++) {
      const gy = y / cell, y0 = Math.floor(gy), fy = gy - y0, sy = fy * fy * (3 - 2 * fy), y1 = (y0 + 1) % p;
      for (let x = 0; x < NS; x++) {
        const gx = x / cell, x0 = Math.floor(gx), fx = gx - x0, sx = fx * fx * (3 - 2 * fx), x1 = (x0 + 1) % p;
        const a = g[y0 * p + x0], b = g[y0 * p + x1], c = g[y1 * p + x0], d = g[y1 * p + x1], top = a + (b - a) * sx;
        out[y * NS + x] += amp * (top + (c + (d - c) * sx - top) * sy);
      }
    }
    amp *= 0.5;
  }
  let m = 0;
  for (const v of out) m += v;
  m /= out.length;
  let sd = 0;
  for (const v of out) sd += (v - m) ** 2;
  sd = Math.sqrt(sd / out.length);
  for (let i = 0; i < out.length; i++) out[i] = clamp(0.5 + (out[i] - m) / (3.4 * sd));
  N = out;
  return out;
}

/** The noise at a point, smoothly between its texels, wrapping every 256. */
export function nz(u: number, v: number): number {
  const T = N ?? noiseTable();
  const x = Math.floor(u), y = Math.floor(v), fx = u - x, fy = v - y;
  const x0 = x & 255, y0 = y & 255, x1 = (x0 + 1) & 255, y1 = (y0 + 1) & 255;
  const a = T[(y0 << 8) | x0], b = T[(y0 << 8) | x1], c = T[(y1 << 8) | x0], d = T[(y1 << 8) | x1], t = a + (b - a) * fx;
  return t + (c + (d - c) * fx - t) * fy;
}
const ridge = (n: number) => 1 - Math.abs(2 * n - 1);
// Integer powers by multiplying: the formulas below run per pixel per frame.
const p7 = (x: number) => { const x2 = x * x, x4 = x2 * x2; return x4 * x2 * x; };
const p10 = (x: number) => { const x2 = x * x, x8 = x2 * x2 * x2 * x2; return x8 * x2; };

// ── An area as a small grid of pixels ──

/**
 * An area's outline as a buffer of `w` × `h` pixels, `pps` of them a
 * square: how much of each pixel it covers (0..255), how deep inside it is
 * (0 at the edge, 1 from EDGE_SQUARES in), and the pixels inside, in order.
 * `ox`, `oy` is where its motion starts (the cone's tip, the circle's
 * centre), in buffer pixels; `maxR` the farthest covered pixel from there.
 * For each pixel inside, in the same order: how far out it is (0..1), the
 * outward direction and its angle, worked out once rather than each frame.
 */
export interface AreaGeom {
  w: number;
  h: number;
  pps: number;
  ox: number;
  oy: number;
  M: Uint8Array;
  E: Float32Array;
  idx: Int32Array;
  maxR: number;
  RN: Float32Array;
  DX: Float32Array;
  DY: Float32Array;
  A: Float32Array;
}

/** The geometry from the coverage a canvas filled the outline with (its alpha, 0..255 per pixel). */
export function geomFromAlpha(alpha: ArrayLike<number>, w: number, h: number, pps: number, ox: number, oy: number): AreaGeom {
  const n = w * h;
  const M = new Uint8Array(n);
  const D = new Float32Array(n);
  const inside: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = alpha[i];
    if (a > 0) {
      M[i] = a;
      D[i] = 1e6;
      inside.push(i);
    }
  }
  // Chamfer distance to the nearest pixel outside, in two passes.
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : D[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (D[i]) D[i] = Math.min(D[i], at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.41, at(x + 1, y - 1) + 1.41);
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (D[i]) D[i] = Math.min(D[i], at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.41, at(x - 1, y + 1) + 1.41);
  }
  const E = new Float32Array(n);
  const deep = EDGE_SQUARES * pps;
  const m = inside.length;
  const RN = new Float32Array(m), DX = new Float32Array(m), DY = new Float32Array(m), A = new Float32Array(m);
  let maxR = 1;
  inside.forEach((i, j) => {
    E[i] = Math.min(1, D[i] / deep);
    const dx = (i % w) + 0.5 - ox, dy = ((i / w) | 0) + 0.5 - oy, r = Math.sqrt(dx * dx + dy * dy) || 1;
    RN[j] = r;
    DX[j] = dx / r;
    DY[j] = dy / r;
    A[j] = Math.atan2(dy, dx);
    if (r > maxR) maxR = r;
  });
  for (let j = 0; j < m; j++) RN[j] /= maxR;
  return { w, h, pps, ox, oy, M, E, idx: Int32Array.from(inside), maxR, RN, DX, DY, A };
}

// ── Each element's body: a value 0..1 per pixel, through its colour ramp ──

/** What every pixel of one frame shares. */
export interface FrameState {
  t: number;
  /** 1, more while the placement burst or a psychic pulse lasts. */
  boost: number;
  /** Lightning: where its crawl jumped to, and how bright it flickers now. */
  jx: number;
  jy: number;
  flick: number;
  /** Thunder: the wave's phase and how far out it has run (0..1 of the area). */
  p: number;
  R: number;
  /** Force: where the sheen is, across the area. */
  sheen: number;
}

/** One pixel: how deep inside (E), how far out (RN, 0..1), the outward direction, the angle, and where in the box (u, v, 0..1). */
export interface Pixel {
  E: number;
  RN: number;
  DX: number;
  DY: number;
  A: number;
  u: number;
  v: number;
}

type Stops = Array<[number, number, number, number, number]>;

interface Look {
  /** How bright the inner edge glows (0 for none). */
  rim: number;
  stops: Stops;
  /** The pixel's value at design pixel `x`, `y` (squares × DESIGN_PX, plus the area's offset). */
  body(f: FrameState, px: Pixel, x: number, y: number): number;
  /** The colour table made from `stops`, 256 rgba entries. */
  lut?: Uint8ClampedArray;
}

function rampTable(stops: Stops): Uint8ClampedArray {
  const out = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    let j = 0;
    while (j < stops.length - 2 && v > stops[j + 1][0]) j++;
    const [p0, ...c0] = stops[j];
    const [p1, ...c1] = stops[j + 1];
    const f = clamp((v - p0) / (p1 - p0 || 1));
    for (let c = 0; c < 4; c++) out[i * 4 + c] = (c0[c] + (c1[c] - c0[c]) * f) * (c === 3 ? 255 : 1);
  }
  return out;
}

/** Noise that streams outward from the origin without smearing: two phases cross-faded. */
function flow(px: Pixel, x: number, y: number, t: number, speed: number, k: number, period: number): number {
  const ph = (t / period) % 1, ph2 = (ph + 0.5) % 1, w = 1 - Math.abs(2 * ph - 1), D = speed * period;
  const u = x * k, v = y * k, dx = px.DX * D, dy = px.DY * D;
  const n = nz(u - dx * ph, v - dy * ph) * w + nz(u - dx * ph2 + 97, v - dy * ph2 + 53) * (1 - w);
  return clamp(0.5 + (n - 0.5) / Math.sqrt(w * w + (1 - w) * (1 - w)));
}

/** The approved design's looks, its formulas as they are. Body opacity stays at about 60 % or less. */
export const LOOKS: Record<string, Look> = {
  fire: {
    rim: 0.5, stops: [[0, 40, 8, 4, 0], [0.12, 70, 12, 6, 0.32], [0.35, 170, 40, 10, 0.45], [0.6, 234, 100, 16, 0.45], [0.82, 252, 170, 50, 0.5], [1, 255, 232, 160, 0.56]],
    body(f, px, x, y) {
      const t = f.t, n = flow(px, x, y, t, 18, 2.6, 1.1), d = nz(x * 5.5 + t * 11, y * 5.5 - t * 13);
      return clamp((n * 0.8 + d * 0.45 + px.E * 0.3 - 0.46 - 0.25) * 2.2 * f.boost);
    },
  },
  cold: {
    rim: 0.85, stops: [[0, 125, 190, 240, 0], [0.5, 125, 190, 240, 0.16], [0.8, 186, 230, 253, 0.3], [1, 240, 249, 255, 0.45]],
    body(f, _px, x, y) {
      const t = f.t, n = nz(x * 1.3 + t * 6, y * 1.3 + t * 2.5), m = nz(x * 2.6 - t * 4.5 + 40, y * 2.6 + 10);
      return clamp((n * 0.7 + m * 0.4 - 0.55) * 1.8) * 0.75;
    },
  },
  lightning: {
    rim: 0.35, stops: [[0, 66, 32, 6, 0], [0.15, 66, 32, 6, 0.3], [0.4, 234, 179, 8, 0.5], [0.7, 254, 249, 195, 0.7], [1, 255, 255, 255, 0.85]],
    body(f, _px, x, y) { return p7(ridge(nz(x * 1.5 + f.jx, y * 1.5 + f.jy))) * f.flick * f.boost; },
  },
  water: {
    rim: 0, stops: [[0, 23, 37, 84, 0.3], [0.3, 30, 64, 175, 0.38], [0.55, 37, 99, 235, 0.42], [0.75, 96, 165, 250, 0.5], [0.9, 191, 219, 254, 0.58], [1, 248, 250, 255, 0.65]],
    body(f, px, x, y) {
      // Two sets of wave crests rolling across, bent by noise, over a darker deep; foam where it meets the edge.
      const t = f.t, e = px.E;
      const w = nz(x * 0.9 + t * 1.2, y * 0.9 - t * 0.8) - 0.5 + (nz(x * 2.2 - t * 2, y * 2.2 + t * 1.4) - 0.5) * 0.25;
      const c1 = p7(0.5 + 0.5 * Math.sin((x * 0.85 + y * 0.5) * 0.3 + w * 10 - t * 2.2));
      const c2 = p7(0.5 + 0.5 * Math.sin((-x * 0.4 + y * 0.9) * 0.21 + w * 8 - t * 1.6));
      let v = 0.12 + nz(x * 0.7 + t, y * 0.7) * 0.25 + c1 * 0.4 + c2 * 0.14;
      if (e < 0.3) {
        const fo = clamp((nz(x * 4 + t * 3, y * 4 - t * 2) - 0.3 - e * 1.6) * 3);
        if (fo > 0.1) v = Math.max(v, 0.8 + fo * 0.2);
      }
      return clamp(v * f.boost);
    },
  },
  acid: {
    rim: 0, stops: [[0, 26, 46, 5, 0.58], [0.3, 77, 124, 15, 0.45], [0.55, 132, 204, 22, 0.45], [0.75, 190, 242, 100, 0.5], [0.9, 236, 252, 203, 0.6], [1, 255, 255, 255, 0.62]],
    body(f, px, x, y) {
      const t = f.t, u = x * 1.5 + t * 3.5, v = y * 1.5 - t * 2.5, n = nz(u, v), spec = clamp((n - nz(u + 1.2, v + 1.2)) * 7 - 0.3), e = px.E;
      let val = 0.3 + (n - 0.5) * 0.6 + e * 0.15;
      if (e < 0.25) val *= 0.2 + (0.8 * e) / 0.25;
      return spec > 0.5 ? Math.max(val, 0.85 + spec * 0.15) : val;
    },
  },
  poison: {
    rim: 0.3, stops: [[0, 26, 46, 5, 0.12], [0.3, 54, 83, 20, 0.32], [0.6, 101, 163, 13, 0.45], [0.85, 163, 230, 53, 0.52], [1, 217, 249, 157, 0.58]],
    body(f, _px, x, y) {
      const t = f.t, v = nz(x * 1.2 + t * 9, y * 1.2 + t * 4) * 0.65 + nz(x * 1.9 - t * 7 + 31, y * 1.9 + t * 5 + 77) * 0.55 - 0.3;
      return clamp((v - 0.22) * 1.9 * f.boost);
    },
  },
  necrotic: {
    rim: 0.45, stops: [[0, 12, 6, 20, 0.25], [0.18, 24, 14, 38, 0.34], [0.45, 59, 7, 100, 0.45], [0.75, 124, 58, 237, 0.6], [1, 221, 214, 254, 0.62]],
    body(f, px, x, y) {
      const t = f.t, r = p7(ridge(flow(px, x, y, t, -7, 1.6, 1.4))), w = nz(x * 3 + t * 1.5, y * 3 - t);
      return clamp(0.18 + r * 0.85 * (0.6 + w * 0.6) * f.boost + (1 - px.RN) * 0.1);
    },
  },
  radiant: {
    rim: 0.55, stops: [[0, 234, 179, 8, 0.08], [0.3, 234, 179, 8, 0.26], [0.6, 250, 204, 21, 0.4], [0.85, 254, 249, 195, 0.55], [1, 255, 255, 255, 0.62]],
    body(f, px, x, y) {
      const t = f.t, rn = px.RN, an = px.A, wob = nz(x * 0.9, y * 0.9) * 2;
      const s2 = Math.max(0, Math.sin(an * 5 - t * 0.22 + 1 + wob));
      const rays = (p10(Math.max(0, Math.sin(an * 7 + t * 0.35 + wob))) + p10(s2) * s2 * s2 * 0.7) * (1 - rn * 0.6) * 0.5;
      return clamp(((1 - rn) ** 1.6 * 0.75 + rays + nz(x * 2 + t * 2, y * 2 - t * 1.6) * 0.2 - 0.05) * f.boost);
    },
  },
  thunder: {
    rim: 0.25, stops: [[0, 87, 83, 78, 0], [0.2, 100, 94, 88, 0.28], [0.6, 150, 143, 138, 0.5], [1, 214, 211, 209, 0.62]],
    body(f, px, x, y) {
      const t = f.t;
      let v = nz(x * 1.1 + t * 0.6, y * 1.1) * 0.18;
      const behind = f.R - px.RN;
      if (f.p < 1.4 && behind > 0) v += Math.exp(-(((behind - 0.08) / 0.1) ** 2)) * nz(x * 3 + t * 6, y * 3 - t * 4) * 2.2 * (1 - f.p / 1.4);
      return clamp(v);
    },
  },
  force: {
    rim: 0, stops: [[0, 167, 139, 250, 0], [0.15, 167, 139, 250, 0.1], [0.5, 196, 181, 253, 0.3], [0.8, 221, 214, 254, 0.5], [1, 245, 243, 255, 0.6]],
    body(f, px, x, y) {
      const band = Math.exp(-(((px.u + px.v) / 2 - f.sheen) ** 2) * 60);
      return clamp(0.08 + (1 - px.E) ** 2.5 * 0.75 + band * 0.45 + nz(x * 2.4 + f.t * 3, y * 2.4) * 0.15);
    },
  },
  psychic: {
    rim: 0.5, stops: [[0, 131, 24, 67, 0.08], [0.3, 190, 24, 93, 0.25], [0.6, 236, 72, 153, 0.42], [0.85, 249, 168, 212, 0.58], [1, 253, 242, 248, 0.62]],
    body(f, px, x, y) {
      const t = f.t, w = (nz(x * 1.4 + t * 1.2, y * 1.4 - t * 0.9) - 0.5) * 5, b = 0.5 + 0.5 * Math.sin(px.RN * 16 + w - t * 3.2);
      return clamp(b * b * b * (0.45 + 0.55 * (1 - px.RN)) * Math.min(1, px.RN / 0.2) * f.boost + 0.06);
    },
  },
};

/** The look of an element with an effect, or null for `none` and a name this page does not know. */
export function lookFor(element: string): Look | null {
  const look = Object.prototype.hasOwnProperty.call(LOOKS, element) ? LOOKS[element] : null;
  if (look && !look.lut) look.lut = rampTable(look.stops);
  return look;
}

/** The placement burst's strength, 1 at once and easing to 0 over BURST_S; `left` the seconds left. */
export const burstEnvelope = (left: number) => (left > 0 ? Math.sin((Math.min(1, left / BURST_S) * Math.PI) / 2) : 0);

/** What every pixel of the frame at `t` shares, for an area of seed `seed`; `env` the placement burst. */
export function frameState(element: string, seed: number, t: number, env: number): FrameState {
  const f: FrameState = { t, boost: 1 + env * 0.35, jx: 0, jy: 0, flick: 1, p: 9, R: 0, sheen: 0 };
  if (element === 'lightning') {
    // The crawl jumps every 70 ms, so it crackles instead of gliding.
    const r = rngFor(seed, 1, Math.floor(t / 0.07));
    f.jx = r() * 256;
    f.jy = r() * 256;
    f.flick = 0.55 + rngFor(seed, 2, Math.floor(t * 30))() * 0.45;
  } else if (element === 'thunder') {
    f.p = (t % 1.7) / 0.8;
    f.R = (1 - (1 - Math.min(1, f.p)) ** 3) * 1.05;
  } else if (element === 'force') {
    f.sheen = ((t * 0.28) % 1.8) - 0.4;
  } else if (element === 'psychic') {
    // A pulse every 2.7 s, decaying over 0.4 s.
    f.boost += Math.max(0, 1 - ((t + (seed % 97) / 10) % 2.7) * 2.5) * 0.35;
  }
  return f;
}

/** Where design pixel coordinates start for this area: an offset into the noise from its seed. */
export const noiseOffset = (seed: number) => ({ x: seed & 255, y: (seed >>> 8) & 255 });

/**
 * The body of one frame into `data` (rgba, the geometry's size): each
 * inside pixel's value through the element's ramp, its alpha by how much
 * of the pixel the area covers. Pixels outside stay clear. `k` is design
 * pixels per buffer pixel.
 */
export function fillBody(data: Uint8ClampedArray, g: AreaGeom, look: Look, f: FrameState, seed: number, k = DESIGN_PX / g.pps): void {
  const lut = look.lut ?? (look.lut = rampTable(look.stops));
  const rim = look.rim;
  const off = noiseOffset(seed);
  const px: Pixel = { E: 0, RN: 0, DX: 0, DY: 0, A: 0, u: 0, v: 0 };
  data.fill(0);
  for (let j = 0; j < g.idx.length; j++) {
    const i = g.idx[j];
    const bx = i % g.w, by = (i / g.w) | 0;
    const dx = bx + 0.5 - g.ox, dy = by + 0.5 - g.oy;
    px.E = g.E[i];
    px.RN = g.RN[j];
    px.DX = g.DX[j];
    px.DY = g.DY[j];
    px.A = g.A[j];
    px.u = bx / g.w;
    px.v = by / g.h;
    // Design pixels counted from where the motion starts, so the grain follows the grid square.
    let v = look.body(f, px, dx * k + off.x, dy * k + off.y);
    if (rim && px.E < 0.3) v = Math.max(v, rim * (1 - px.E / 0.3));
    if (v <= 0) continue;
    const li = (v >= 1 ? 255 : (v * 255) | 0) * 4, o = i * 4;
    data[o] = lut[li];
    data[o + 1] = lut[li + 1];
    data[o + 2] = lut[li + 2];
    data[o + 3] = (lut[li + 3] * g.M[i]) / 255;
  }
}

// ── Particles: where each is at a moment, from the seed and the time ──

/** One particle slot at time `t`: which life it is in, how old it is, how long it lives, and its numbers. */
export interface Slot {
  j: number;
  age: number;
  life: number;
  /** age / life */
  k: number;
  rand: () => number;
}

/**
 * Slot `j` of kind `kind` at time `t`: it lives `lifeMin`..`lifeMax`
 * seconds (fixed per slot), then starts again somewhere new, its numbers
 * drawn from the seed, the slot and which life it is in.
 */
export function slotAt(seed: number, kind: number, j: number, t: number, lifeMin: number, lifeMax: number): Slot {
  const r0 = rngFor(seed, 100 + kind, j);
  const life = lifeMin + r0() * (lifeMax - lifeMin);
  const tt = t + r0() * life;
  const cycle = Math.floor(tt / life);
  const age = tt - cycle * life;
  return { j, age, life, k: age / life, rand: rngFor(seed, 200 + kind * 31 + j, cycle) };
}

/** How many particles an area of `squares` square squares keeps at most, as in the design. */
export const particleCap = (squares: number) => Math.max(5, 48 * Math.min(1, (squares / 36) * 2.2));

// ── The time budget for all areas together ──

/** The effect levels, from everything down to the still picture. */
export const FX_FULL = 0;
export const FX_NO_PARTICLES = 1;
export const FX_HALF_RES = 2;
export const FX_STILL = 3;

/**
 * Steps the effects down while the areas cost too much: over `limitMs` on
 * average across a window of frames, one level down (no particles, then
 * half the buffer resolution, then the still picture). At or under half of
 * it for `retry` windows, one level up again. A step down soon after a step
 * up doubles that wait (at most sixteen times), so it does not see-saw. The
 * still picture records nothing, so `tick` tries half resolution again
 * after `stillMs`, doubling after each failed try (3, 6, 12, 24, 48 s), and
 * `zoomed` tries it at once.
 */
export class AreaBudget {
  level = FX_FULL;
  private sum = 0;
  private n = 0;
  private calm = 0;
  private wait: number;
  private climbed = false;
  private stillAt = -1;

  constructor(
    private readonly limitMs = 6, private readonly window = 15,
    private readonly retry = 20, private readonly stillMs = 3000,
  ) {
    this.wait = retry;
  }

  /** One animated frame's cost of the areas, in milliseconds. */
  record(ms: number): void {
    if (this.level >= FX_STILL) return;
    this.sum += ms;
    if (++this.n < this.window) return;
    const avg = this.sum / this.n;
    this.sum = 0;
    this.n = 0;
    if (avg > this.limitMs) {
      if (this.climbed) this.wait = Math.min(this.wait * 2, this.retry * 16);
      this.climbed = false;
      this.level++;
      this.calm = 0;
      this.stillAt = -1;
    } else if (avg <= this.limitMs / 2 && this.level > FX_FULL && ++this.calm >= this.wait) {
      this.level--;
      this.calm = 0;
      this.climbed = true;
    }
  }

  /** Each repaint, at `t` ms: the still picture tries half resolution again after a while. */
  tick(t: number): void {
    if (this.level < FX_STILL) return;
    if (this.stillAt < 0) this.stillAt = t;
    else if (t - this.stillAt >= (this.stillMs * this.wait) / this.retry) this.probe();
  }

  /** The zoom changed what the areas cost: the still picture tries half resolution; other levels stay. */
  zoomed(): void {
    if (this.level >= FX_STILL) this.probe();
  }

  /** Half resolution again, as a step up: going still again doubles the wait. */
  private probe(): void {
    this.level = FX_HALF_RES;
    this.sum = 0;
    this.n = 0;
    this.calm = 0;
    this.climbed = true;
    this.stillAt = -1;
  }

  reset(): void {
    this.level = FX_FULL;
    this.sum = 0;
    this.n = 0;
    this.calm = 0;
    this.wait = this.retry;
    this.climbed = false;
    this.stillAt = -1;
  }
}
