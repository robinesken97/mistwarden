// Added for Mistwarden on 2027-01-01.
// ============================================
// Weather drawn on the map by WebGL2, in map coordinates, so it moves and zooms with the
// map and stays on it. Own code. Two passes on one canvas:
//   veil   the whole map: rain, fog, blown sand, smoke, settled snow. Its clouds are read from a noise texture made once.
//   bits   one small quad per flake, leaf, grain or spark, each with its own speed, size and turn; costs only what it covers.
// Premultiplied alpha; where a colour is brighter than its alpha it adds light (embers, sparkles).
// The storm's lightning is no light added here, which would only veil the map, but a gain on it: LIGHTNING below.
// ============================================

import { WEATHER_KINDS, type Box, type Weather, type WeatherKind } from '@/utils/weather';

/** The shader's time wraps here: float32 keeps parts of a pixel only for a while. shortcut: fog jumps once an hour. */
const WRAP = 3600;

/**
 * How bright the storm's lightning is at second `t`, 0..1: one strike somewhere in every 9 s, a soft double
 * flicker. Never more than two flashes a second (WCAG 2.3.1).
 */
export function lightningAt(t: number): number {
  const window = Math.floor(t / 9);
  const strike = window * 9 + 1 + 7 * Math.abs(Math.sin(window * 12.9898) % 1);
  const pulse = (since: number) => (since < 0 ? 0 : since < 0.08 ? since / 0.08 : Math.exp(-(since - 0.08) * 7));
  return Math.min(1, pulse(t - strike) + 0.6 * pulse(t - strike - 0.5));
}

/** What the lightning's canvas is filled with. Blended with `soft-light`: a dark map gets about twice as bright, more so in blue, its blacks staying black, and a light one never goes white. */
export const LIGHTNING = 'rgb(210 222 246)';

const HEAD = `#version 300 es
precision highp float;
precision highp int;
uniform vec2 uRes, uPan, uMap, uDir;
uniform float uZoom, uScale, uTime, uSpeed, uDensity, uFlash;
uniform int uKind;
uniform sampler2D uShelter, uNoise;
`;

/** How open the sky is over this pixel: 0 in a sheltered area, whatever reaches over its edge. */
const OPEN = `
vec2 mapAt() { return (vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uScale - uPan) / uZoom; }
float openSky() { return 1.0 - smoothstep(0.90, 1.0, texture(uShelter, mapAt() / uMap).r); }
`;

const FULL_VERTEX = `${HEAD}
void main() { gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0); }
`;

const VEIL = `${HEAD}${OPEN}
out vec4 colour_;

float hash(vec2 p) {
  p = fract(mod(p, 289.0) * vec2(0.1031, 0.11369));
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x);
}
vec2 hash2(vec2 p) { return vec2(hash(p), hash(p + 17.17)); }
/* One premultiplied layer over another. */
void over(inout vec4 o, vec3 colour, float alpha) { o = vec4(colour * alpha, alpha) + o * (1.0 - alpha); }

/* Falling streaks: q.y runs along the wind, one streak at most in each cell of a column. */
float streaks(vec2 q, vec2 cell, float v, float len, float width, float seed) {
  float col = floor(q.x / cell.x);
  float off = hash(vec2(col, seed));
  float y = (q.y - v * (0.85 + 0.3 * off) * uTime) / cell.y + off;
  float row = floor(y);
  vec2 h = hash2(vec2(col, row) + seed);
  if (hash(vec2(row, col) + seed * 3.0) > uDensity) return 0.0;
  vec2 p = vec2(fract(q.x / cell.x) * cell.x, fract(y) * cell.y);
  float w = max(width, 0.7 / uZoom);
  float x0 = mix(w, cell.x - w, h.x), y0 = h.y * (cell.y - len);
  float along = clamp((p.y - y0) / len, 0.0, 1.0);
  float d = length(vec2(p.x - x0, max(max(y0 - p.y, p.y - y0 - len), 0.0)));
  return smoothstep(w, 0.0, d) * along;
}

/* The fog's thickness at one place: wide banks drawn out along the wind, slowly folding into each other. */
float banks(vec2 q, vec2 fold, float run) {
  return texture(uNoise, vec2(q.x / 1500.0, (q.y - run) / 2300.0) + fold).r * 0.70
       + texture(uNoise, vec2(q.y - run * 1.5, q.x) / vec2(1500.0, 900.0) + fold).g * 0.30;
}

void main() {
  vec2 p = mapAt();
  float open_ = openSky();
  if (open_ <= 0.01) discard;

  vec2 d = uDir;                                     /* where it goes */
  vec2 q = vec2(dot(p, vec2(-d.y, d.x)), dot(p, d)); /* x across, y along */
  float s = uSpeed;
  vec4 o = vec4(0.0);

  if (uKind == 0 || uKind == 1) {             /* rain, storm */
    bool storm = uKind == 1;
    float f = storm ? 1.35 : 1.0;
    if (storm) over(o, vec3(0.02, 0.05, 0.12), 0.34 * (1.0 - uFlash));
    else over(o, vec3(0.10, 0.16, 0.28), 0.10);
    /* rings where drops land */
    vec2 g = p / 44.0;
    vec2 id = floor(g);
    float phase = fract(uTime * 1.7 + hash(id));
    float turn = floor(uTime * 1.7 + hash(id));
    vec2 at = 0.25 + 0.5 * hash2(id + turn);
    float ring = length((fract(g) - at) * 44.0) - phase * 8.0;
    if (hash(id + turn * 7.0) < uDensity * 0.8) over(o, vec3(0.78, 0.85, 0.95), smoothstep(1.4, 0.0, abs(ring)) * (1.0 - phase) * 0.4);
    float k = 0.3 + 0.7 * s;
    over(o, vec3(0.66, 0.74, 0.90), streaks(q, vec2(11.0, 70.0), 520.0 * s * f, 18.0 * k, 0.6, 3.0) * 0.45);
    over(o, vec3(0.74, 0.82, 0.96), streaks(q, vec2(19.0, 130.0), 760.0 * s * f, 34.0 * k * f, 0.9, 11.0) * 0.72);
    over(o, vec3(0.86, 0.91, 1.00), streaks(q, vec2(41.0, 230.0), 1050.0 * s * f, 62.0 * k * f, 1.3, 23.0) * 0.85);
  } else if (uKind == 2) {                    /* snow that has settled: a patchy dusting, still */
    float lie = texture(uNoise, p / 900.0).r * 0.6 + texture(uNoise, p / 260.0).g * 0.4;
    float grain = texture(uNoise, p / 210.0).b * 0.6 + texture(uNoise, p.yx / 90.0).b * 0.4;
    over(o, vec3(0.80, 0.86, 0.95), 0.05 + smoothstep(0.26, 0.86, lie + (grain - 0.5) * 0.6) * (0.10 + 0.24 * uDensity));
  } else if (uKind == 3) {                    /* mist */
    float run = 26.0 * s * uTime;
    vec2 fold = (texture(uNoise, p / 2600.0 + uTime * 0.0016).rg - 0.5) * 0.10;
    float bank = banks(q, fold, run);
    /* the same a little towards the light: where it is thinner there, this side is lit */
    float lit = clamp(0.5 + (bank - banks(q + vec2(-42.0, -42.0), fold, run)) * 4.0, 0.0, 1.0);
    float wisp = texture(uNoise, vec2(q.x / 430.0, (q.y - run * 1.8) / 980.0) + fold * 2.0).g;
    float dense = smoothstep(0.34, 0.74, bank + (wisp - 0.5) * 0.16);
    /* up to Medium the grid shows through the thickest bank */
    float veil = 0.14 + 0.16 * uDensity, full = 0.28 + 0.14 * uDensity + 0.36 * uDensity * uDensity * uDensity;
    over(o, mix(vec3(0.50, 0.56, 0.62), vec3(0.80, 0.84, 0.88), 0.2 + 0.4 * dense + 0.4 * lit), mix(veil, full, dense) * (0.90 + 0.20 * wisp));
  } else if (uKind == 4) {                    /* sand: long sheets driven over the ground, never thicker than lets the map through */
    float run = 230.0 * s * uTime;
    float gust = texture(uNoise, vec2(q.x / 640.0, (q.y - run) / 2600.0)).r;
    float sheet = texture(uNoise, vec2(q.x / 210.0, (q.y - run * 1.5) / 1900.0) + (gust - 0.5) * 0.12).g;
    float fine = texture(uNoise, vec2(q.x / 260.0, (q.y - run * 2.4) / 3000.0)).b;
    float thick = smoothstep(0.34, 0.70, gust * 0.6 + sheet * 0.4);
    over(o, vec3(0.72, 0.50, 0.30), 0.13 + 0.17 * uDensity);
    over(o, mix(vec3(0.78, 0.55, 0.34), vec3(0.95, 0.76, 0.52), fine), (0.35 * thick + 0.65 * thick * smoothstep(0.35, 0.65, fine)) * (0.14 + 0.26 * uDensity));
  } else if (uKind == 5) {                    /* ash: thin dark smoke */
    float run = 16.0 * s * uTime;
    float smoke = texture(uNoise, vec2(q.x / 700.0, (q.y - run) / 1000.0)).r * 0.6 + texture(uNoise, vec2(q.x / 300.0, (q.y - run * 1.7) / 420.0)).g * 0.4;
    over(o, mix(vec3(0.07, 0.06, 0.06), vec3(0.27, 0.24, 0.22), smoke), 0.14 + (0.12 + 0.20 * uDensity) * smoothstep(0.36, 0.66, smoke));
  }
  colour_ = o * open_;
}
`;

/** Map pixels per quad when the density is heavy, by kind; 0: a kind that is all veil. */
const ROOM: Record<WeatherKind, number> = { rain: 0, storm: 0, snow: 300, mist: 0, sand: 620, ash: 520, leaves: 6400, sparkles: 1150 };
/** Quads at most, on the largest maps: the weather there is thinner. */
const MOST = 60_000;

const BITS_VERTEX = `${HEAD}
out vec2 vAt;              /* from the bit's middle, in map pixels, turned with the bit */
flat out vec4 vRnd;
flat out vec4 vShape;      /* size, softness or flatness, strength, sort */
flat out vec2 vTurn;       /* the turn's sine and cosine, for what does not turn with it (shadow, light) */

uvec4 pcg(uvec4 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
  v ^= v >> 16u;
  v.x += v.y * v.w; v.y += v.z * v.x; v.z += v.x * v.y; v.w += v.y * v.z;
  return v;
}
vec4 rnd(uint seed) { return vec4(pcg(uvec4(uint(gl_InstanceID), seed, 7u, 31u)) >> 8u) / 16777216.0; }

void main() {
  vec4 a = rnd(1u), b = rnd(2u), c = rnd(3u);
  vec2 d = uDir, side = vec2(-d.y, d.x);
  float t = uTime, s = uSpeed, turn = 0.0, size = 1.0, soft = 0.0, strength = 1.0, sort = 0.0, reach = 1.0, squash = 1.0;
  vec2 v, sway = vec2(0.0);

  if (uKind == 2) {                           /* snow: many far and small, a few near, large and out of focus */
    float near = pow(a.z, 4.5);
    size = mix(0.9, 3.0, a.w * a.w) + 6.0 * near;
    soft = clamp(mix(0.35, 1.0, b.w) + near, 0.35, 1.0);
    strength = mix(0.5, 1.0, b.z) * mix(1.0, 0.6, near);
    v = d * s * (24.0 + 30.0 * a.w + 70.0 * near) + side * (b.x - 0.5) * 16.0;
    sway = side * sin(t * (0.4 + 0.9 * b.y) + 6.28 * c.x) * (4.0 + 12.0 * c.y) + d * sin(t * 0.7 + 6.28 * c.z) * 6.0;
    reach = size * 1.25;
  } else if (uKind == 4) {                    /* sand: streaks of every length, and grains */
    bool grain = a.z < 0.35;
    size = grain ? 1.2 + b.x * 1.6 : mix(7.0, 62.0, pow(b.x, 2.2));
    soft = grain ? 0.55 + 0.5 * b.y : mix(0.35, 0.95, b.y);
    strength = mix(0.10, 0.46, pow(b.z, 1.6)) * (grain ? 1.5 : 1.0);
    v = d * s * mix(330.0, 720.0, a.w);
    sway = side * sin(t * (1.0 + b.w) + 6.28 * c.x) * 5.0;
    turn = (c.y - 0.5) * 0.16;
    reach = size;
  } else if (uKind == 5) {
    sort = a.z < 0.035 ? 1.0 : 0.0;
    if (sort > 0.5) {                         /* embers */
      size = 1.7 + 1.2 * b.x;
      strength = 0.62 + 0.38 * sin(t * (4.0 + 5.0 * b.y) + 6.28 * b.z);
      v = d * s * (40.0 + 46.0 * a.w) + side * (b.w - 0.5) * 24.0;
      sway = side * sin(t * (0.9 + b.x) + 6.28 * c.x) * 17.0 + d * sin(t * 1.3 + 6.28 * c.y) * 9.0;
      reach = size * 8.0;
    } else {                                  /* ash: crumbs, thin flakes, a few larger ones */
      float large = pow(a.w, 12.0);
      size = mix(3.6, 11.5, b.x * b.x) + 6.0 * large;
      soft = mix(0.30, 0.95, c.w);            /* how round it is */
      squash = 0.30 + 0.70 * abs(sin(t * (0.5 + 1.1 * b.y) * s + 6.28 * b.z)); /* turning over: thin */
      strength = mix(0.55, 0.90, b.w);
      turn = 6.28 * c.x + t * (c.y - 0.5) * 2.0;
      v = d * s * (18.0 + 26.0 * a.w + 16.0 * large) + side * (c.z - 0.5) * 14.0;
      sway = side * sin(t * (0.5 + 0.8 * b.y) + 6.28 * b.z) * (6.0 + 12.0 * b.x);
      reach = size * 1.7;
    }
  } else if (uKind == 6) {                    /* leaves, with a shadow on the ground under them */
    float high = 0.5 + 0.5 * sin(t * (0.5 + 0.6 * b.x) + 6.28 * b.y);
    size = mix(6.6, 10.6, a.w) * (0.92 + 0.16 * high);
    soft = high;
    squash = 0.34 + 0.66 * abs(sin(t * (0.9 + 0.9 * b.z) * (0.5 + 0.5 * s) + 6.28 * b.w));
    sort = a.z;
    turn = 6.28 * c.x + t * (c.y - 0.5) * 3.2 * s;
    v = d * s * (44.0 + 52.0 * c.z) + side * (c.w - 0.5) * 26.0;
    sway = side * sin(t * (0.6 + 0.5 * b.x) + 6.28 * b.y) * 26.0 + d * sin(t * (0.5 + 0.4 * b.z) + 6.28 * c.w) * 20.0;
    reach = size * 1.4 + 12.0;
  } else {                                    /* sparkles: fine motes, and among them stars that come and go */
    sort = a.z < 0.24 ? 1.0 : 0.0;
    float wave = max(0.0, sin(t * (0.5 + 0.9 * b.x) * (0.6 + 0.4 * s) + 6.28 * b.y));
    strength = sort > 0.5 ? pow(wave, 3.0) : 0.25 + 0.75 * wave;
    size = sort > 0.5 ? mix(15.0, 38.0, b.z * b.z) * (0.55 + 0.45 * strength) : mix(1.2, 3.0, b.z);
    v = d * s * (7.0 + 15.0 * a.w) + side * (c.x - 0.5) * 9.0;
    sway = vec2(sin(t * 0.5 + 6.28 * c.y), cos(t * (0.4 + 0.3 * c.z) + 6.28 * c.w)) * 11.0;
    reach = size * (sort > 0.5 ? 1.6 : 5.0);
  }

  /* Over the map and a little past it, so that none comes or goes in sight. */
  const float PAST = 70.0;
  vec2 box = uMap + 2.0 * PAST;
  vec2 at = mod(a.xy * box + v * t, box) - PAST + sway;

  float shelter = textureLod(uShelter, at / uMap, 0.0).r;
  /* A leaf is gone before it reaches the wall, a grain at it. */
  strength *= uKind == 6 ? 1.0 - smoothstep(0.45, 0.85, shelter) : 1.0 - smoothstep(0.80, 1.0, shelter);
  /* Gusts: thicker and thinner stretches that travel with the wind. */
  vec2 q = vec2(dot(at, side), dot(at, d));
  if (uKind == 4) strength *= smoothstep(0.30, 0.66, textureLod(uNoise, vec2(q.x / 640.0, (q.y - 230.0 * s * t) / 2600.0), 0.0).r) * 1.25 + 0.12;
  if (uKind == 2 || uKind == 5) strength *= 0.45 + 0.75 * smoothstep(0.34, 0.60, textureLod(uNoise, (at - d * s * 30.0 * t) / 900.0, 0.0).g);

  /* Never thinner than a canvas pixel: what would be is fainter instead. */
  float px = 1.0 / (uZoom * uScale);
  if (uKind != 4 && uKind != 6 && size < px) { strength *= size / px; reach *= px / size; size = px; }

  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  if (uKind == 4) {
    float w = max(soft, 0.8 * px) + px;
    vec2 along = d * cos(turn) + side * sin(turn);
    vAt = corner * vec2(w, reach);
    at += vec2(-along.y, along.x) * vAt.x + along * vAt.y;
  } else {
    vAt = corner * (reach + px);
    at += vAt;
  }
  if (strength < 0.01) at = vec2(-1e5);
  vRnd = vec4(b.w, c.z, c.w, b.z);
  vShape = vec4(size, uKind == 5 || uKind == 6 ? squash : soft, strength, sort);
  if (uKind == 5) vRnd.x = soft;
  if (uKind == 6) vRnd.x = soft;
  vTurn = vec2(sin(turn), cos(turn));
  vec2 clip = (at * uZoom + uPan) * uScale / uRes * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}
`;

const BITS = `${HEAD}${OPEN}
in vec2 vAt;
flat in vec4 vRnd, vShape;
flat in vec2 vTurn;
out vec4 colour_;

vec2 turned(vec2 p) { return vec2(vTurn.y * p.x + vTurn.x * p.y, -vTurn.x * p.x + vTurn.y * p.y); }

/* A leaf's outline, 0 on it and below inside: two circles' overlap, pointed at both ends, its edge a little toothed. */
float leaf(vec2 l, float size, float wide) {
  float y = l.y / size;
  float half_ = size * wide * (1.0 - y * y) * (1.0 - 0.28 * y) * (1.0 + 0.10 * abs(fract(y * 5.0) - 0.5));
  return max(abs(l.x) - half_, abs(l.y) - size);
}

/* How far an ash flake's corner k lies from its middle, 1 = its size. */
float scrap(float k) { return clamp(texture(uNoise, vRnd.yz + k * vec2(0.137, 0.271)).b * 1.8 - 0.1, 0.55, 1.15); }

void main() {
  float px = 1.0 / (uZoom * uScale), size = vShape.x, strength = vShape.z;
  float r = length(vAt);
  vec4 o = vec4(0.0);

  if (uKind == 2) {                           /* snow */
    float lump = texture(uNoise, vRnd.xy + vAt / max(r, 0.01) * 0.035).b - 0.5;
    float edge = size * (1.0 + 0.45 * lump);
    o = vec4(0.95, 0.97, 1.0, 1.0) * smoothstep(edge + px * 0.5, edge * (1.0 - vShape.y) - px * 0.5, r) * strength;
  } else if (uKind == 4) {                    /* sand */
    float y = abs(vAt.y) / size;
    float a = smoothstep(vShape.y + px, 0.0, abs(vAt.x)) * (1.0 - y * y) * strength;
    o = vec4(mix(vec3(0.60, 0.44, 0.25), vec3(0.98, 0.87, 0.64), smoothstep(0.15, 0.75, vRnd.y)), 1.0) * min(a, 0.6);
  } else if (uKind == 5 && vShape.w > 0.5) {  /* embers */
    float light = exp(-r / (size * 1.9)) * 0.62 + smoothstep(size + px, size * 0.25, r);
    float core = smoothstep(size * 0.9, 0.0, r);
    o = vec4(mix(vec3(1.0, 0.44, 0.09), vec3(1.0, 0.80, 0.42), core) * light, light * 0.25) * strength;
  } else if (uKind == 5) {                    /* ash */
    vec2 l = turned(vAt);
    l.x /= vRnd.x;                            /* long or round */
    l.y /= vShape.y;                          /* seen from the side while it turns over */
    /* a torn scrap: five to eight corners, each its own way from the middle, worn round and soft at the edge, as burnt paper is */
    float corners = 5.0 + floor(vRnd.w * 3.99), part = 6.2832 / corners;
    float turn = atan(l.y, l.x) + 3.1416, k = floor(turn / part), at = turn - k * part;
    float r0 = scrap(k), r1 = scrap(mod(k + 1.0, corners));
    float edge = size * r0 * r1 * sin(part) / max(r0 * sin(at) + r1 * sin(part - at), 0.01);
    edge *= 0.90 + 0.25 * texture(uNoise, vRnd.yz + l / 70.0).b;
    float in_ = smoothstep(edge * 1.12 + px, edge * 0.45 - px, length(l));
    /* thin and bent: one side of a fold catches the light; charred towards the edge */
    float fold = smoothstep(-0.12, 0.12, dot(l / size, vec2(vRnd.z - 0.5, 0.6)) + (vRnd.y - 0.5) * 0.5);
    float tone = mix(0.22, 0.56, vRnd.y);
    tone *= mix(0.78, 1.12, fold) * mix(1.0, 0.72, smoothstep(0.55, 1.0, length(l) / max(edge, 0.01)));
    tone += (texture(uNoise, vRnd.wz + vAt / 90.0).b - 0.5) * 0.10;
    o = vec4(vec3(1.0, 0.97, 0.94) * clamp(tone, 0.12, 0.95), 1.0) * in_ * strength;
  } else if (uKind == 6) {                    /* leaves */
    float wide = mix(0.30, 0.52, vRnd.y), high = vRnd.x;
    vec2 shade = turned(vAt - vec2(2.0, 3.2) * (0.6 + 1.9 * high));
    shade.x /= vShape.y;
    o = vec4(0.0, 0.0, 0.0, smoothstep(1.6 + 2.6 * high, -2.0 - 2.0 * high, leaf(shade, size, wide)) * mix(0.50, 0.26, high));
    vec2 l = turned(vAt);
    l.x /= vShape.y;
    float body = leaf(l, size, wide) * vShape.y;
    vec3 c = vShape.w < 0.34 ? vec3(0.83, 0.45, 0.11) : vShape.w < 0.56 ? vec3(0.66, 0.22, 0.10) : vShape.w < 0.80 ? vec3(0.80, 0.64, 0.20) : vec3(0.47, 0.30, 0.16);
    c *= 0.86 + 0.28 * vRnd.z;
    float mid = abs(l.x), rib = abs(fract((l.y + mid * 1.1) / size * 2.6) - 0.5) * size / 2.6;
    c *= 1.0 - 0.34 * smoothstep(0.55 + px, 0.05, mid) - 0.13 * smoothstep(0.5 + px, 0.0, rib);
    c *= l.x > 0.0 ? 0.84 : 1.04;             /* folded along its middle */
    c *= 0.90 + 0.22 * texture(uNoise, vRnd.yz + l / 60.0).b;
    float a = smoothstep(px, -px, body);
    /* the stalk */
    a = max(a, smoothstep(0.55 + px, 0.15, mid) * step(size * 0.9, l.y) * step(l.y, size * 1.32) * 0.9);
    o = vec4(c * a, a) + o * (1.0 - a);
    o *= strength;
  } else {                                    /* sparkles */
    vec3 c = vRnd.y < 0.58 ? vec3(0.72, 0.58, 1.0) : vec3(1.0, 0.80, 0.42);
    float light;
    if (vShape.w > 0.5) {
      vec2 a = abs(vAt) / size;
      float ray = exp(-a.x * 3.0 - a.y * 2.2 * size) + exp(-a.y * 3.0 - a.x * 2.2 * size);
      light = ray * 0.85 + exp(-r / size * 4.2) * 0.60 + exp(-r * r / (size * size) * 70.0) * 0.9;
      light *= smoothstep(1.6, 1.0, r / size);
      c = mix(c, vec3(1.0), smoothstep(0.5, 1.5, light) * 0.8);
    } else {
      light = exp(-r / (size * 1.5)) * 0.5 + smoothstep(size + px, size * 0.2, r) * 0.9;
      light *= smoothstep(5.0, 3.0, r / size);
    }
    o = vec4(c * light, min(1.0, light) * 0.25) * strength;
  }
  colour_ = o * openSky();
}
`;

const NOISE = 256;

/** Three fields of cloud noise (two soft, one fine) that repeat without a seam: what the veil and the bits' edges are made of. Always the same. */
export function noisePixels(): Uint8Array<ArrayBuffer> {
  let seed = 20270101;
  const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  const fields = [[4, 5], [4, 5], [24, 3]].map(([start, octaves]) => {
    const out = new Float32Array(NOISE * NOISE);
    let weight = 1;
    for (let o = 0, n = start; o < octaves; o++, n *= 2, weight *= 0.5) {
      const turn = Float32Array.from({ length: n * n }, () => random() * Math.PI * 2);
      const gx = turn.map(Math.cos), gy = turn.map(Math.sin);
      for (let y = 0; y < NOISE; y++) {
        const v = ((y + 0.5) / NOISE) * n, j = Math.floor(v), fy = v - j, wy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
        const row = (j % n) * n, next = ((j + 1) % n) * n;
        for (let x = 0; x < NOISE; x++) {
          const u = ((x + 0.5) / NOISE) * n, i = Math.floor(u), fx = u - i, wx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
          const a = row + i, b = row + ((i + 1) % n), c = next + i, d = next + ((i + 1) % n);
          const top = gx[a] * fx + gy[a] * fy, right = gx[b] * (fx - 1) + gy[b] * fy;
          const low = gx[c] * fx + gy[c] * (fy - 1), end = gx[d] * (fx - 1) + gy[d] * (fy - 1);
          out[y * NOISE + x] += weight * (top + wx * (right - top) + wy * (low - top + wx * (end - low - right + top)));
        }
      }
    }
    return out;
  });
  const pixels = new Uint8Array(NOISE * NOISE * 4).fill(255);
  fields.forEach((field, channel) => {
    const most = field.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    field.forEach((v, i) => { pixels[i * 4 + channel] = Math.round(127.5 + (127.5 * v) / most); });
  });
  return pixels;
}

/** How far outside a sheltered area it begins to be felt, in map pixels: leaves fade over this stretch. */
const LEE = 40;

/** A canvas over the whole map, at most 1024 px long, and the areas as paths on it. */
function areaCanvas(map: { width: number; height: number }, areas: readonly Box[], draw: (ctx: CanvasRenderingContext2D, paths: Path2D[], scale: number) => void): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 1024 / Math.max(map.width, map.height));
  canvas.width = Math.max(1, Math.round(map.width * scale));
  canvas.height = Math.max(1, Math.round(map.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  draw(ctx, areas.map((box) => {
    const path = new Path2D();
    path.rect(box.x * scale, box.y * scale, box.width * scale, box.height * scale);
    return path;
  }), scale);
  return canvas;
}

/** The sheltered areas as a mask: white inside, falling to black over LEE map pixels outside. */
export const shelterMask = (map: { width: number; height: number }, areas: readonly Box[]) => areaCanvas(map, areas, (ctx, paths, scale) => {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.globalCompositeOperation = 'lighten';
  ctx.lineJoin = 'round';
  for (const path of paths) {
    for (let out = LEE; out > 0; out -= 2) {
      const grey = Math.round(255 * (1 - out / LEE));
      ctx.strokeStyle = `rgb(${grey} ${grey} ${grey})`;
      ctx.lineWidth = 2 * out * scale;
      ctx.stroke(path);
    }
    ctx.fillStyle = '#fff';
    ctx.fill(path);
  }
});

/** What the lightning lights: everything but the sheltered areas. */
export const lightningMask = (map: { width: number; height: number }, areas: readonly Box[]) => areaCanvas(map, areas, (ctx, paths) => {
  ctx.fillStyle = LIGHTNING;
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.globalCompositeOperation = 'destination-out';
  paths.forEach((path) => ctx.fill(path));
});

export interface WeatherDraw {
  weather: Weather & { kind: WeatherKind };
  zoom: number;
  pan: { x: number; y: number };
  /** The map's size in map pixels. */
  map: { width: number; height: number };
  /** Canvas pixels per CSS pixel. */
  scale: number;
  /** Seconds. */
  time: number;
  /** The lightning now, 0..1: the storm's dark veil lifts with it. */
  flash: number;
}

const UNIFORMS = ['uRes', 'uPan', 'uMap', 'uDir', 'uZoom', 'uScale', 'uTime', 'uSpeed', 'uDensity', 'uFlash', 'uKind', 'uShelter', 'uNoise'] as const;

/** The weather on a canvas, or null where WebGL2 is missing (then the map has none). */
export function createWeather(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false });
  if (!gl) return null;
  const build = (vertex: string, fragment: string) => {
    const program = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) console.error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    return gl.getProgramParameter(program, gl.LINK_STATUS)
      ? { program, u: Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(program, n)])) as Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null> }
      : null;
  };
  const veil = build(FULL_VERTEX, VEIL), bits = build(BITS_VERTEX, BITS);
  if (!veil || !bits) return null;
  const texture = (unit: number, wrap: number) => {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, wrap]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  };
  texture(1, gl.REPEAT);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, NOISE, NOISE, 0, gl.RGBA, gl.UNSIGNED_BYTE, noisePixels());
  texture(0, gl.CLAMP_TO_EDGE);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  return {
    gl,
    setShelter(mask: HTMLCanvasElement) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, mask);
    },
    draw({ weather, zoom, pan, map, scale, time, flash }: WeatherDraw) {
      const { width, height } = canvas;
      const rad = (weather.direction * Math.PI) / 180;
      // Calm 0.55, breezy 1, a gale 1.8 times the kind's own speed; light 0.3, medium 0.65, heavy 1.
      const speed = 0.55 * (1.8 / 0.55) ** weather.wind, density = 0.3 + 0.7 * weather.density;
      const bind = ({ program, u }: NonNullable<typeof veil>) => {
        gl.useProgram(program);
        gl.uniform2f(u.uRes, width, height);
        gl.uniform2f(u.uPan, pan.x, pan.y);
        gl.uniform2f(u.uMap, map.width, map.height);
        gl.uniform2f(u.uDir, Math.sin(rad), -Math.cos(rad));
        gl.uniform1f(u.uZoom, zoom);
        gl.uniform1f(u.uScale, scale);
        gl.uniform1f(u.uTime, time % WRAP);
        gl.uniform1f(u.uSpeed, speed);
        gl.uniform1f(u.uDensity, density);
        gl.uniform1f(u.uFlash, flash);
        gl.uniform1i(u.uKind, WEATHER_KINDS.indexOf(weather.kind));
        gl.uniform1i(u.uShelter, 0);
        gl.uniform1i(u.uNoise, 1);
      };
      gl.viewport(0, 0, width, height);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      // Nothing outside the map, and no work there either.
      const left = Math.round(pan.x * scale), top = Math.round(pan.y * scale);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(left, height - top - Math.round(map.height * zoom * scale), Math.round(map.width * zoom * scale), Math.round(map.height * zoom * scale));
      if (weather.kind !== 'leaves' && weather.kind !== 'sparkles') {
        gl.disable(gl.BLEND);
        bind(veil);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      const room = ROOM[weather.kind];
      if (!room) return;
      gl.enable(gl.BLEND);
      bind(bits);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.min(MOST, Math.round((map.width * map.height * density) / room)));
    },
  };
}
