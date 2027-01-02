// The throw of a roll, worked out before the first picture: where every die is at every moment until it lies still.
// Rigid bodies on a table with gravity, friction and bounces. Only + - * / and Math.sqrt on numbers from the seed, which every
// browser rounds the same way, so every screen shows the same throw. Afterwards the body of each die is turned by one of its own
// symmetries, so that the face the server rolled is the one that ends on top. Units: CSS pixels and seconds, z up, y up.
import { dieFaces, type DieKind, type Face, type Vec, cross, dot, sub, mul, norm } from './geometry';
import { seeded, type PlannedDie } from './plan';

export type Quat = [number, number, number, number];
/** One knock: on the table or of two dice. `force` 0 to 1. */
export interface Hit { ms: number; force: number }
/** Seven numbers (x, y, z, quaternion) per die and frame. */
export interface Throw { frames: Float32Array; count: number; hits: Hit[]; settledMs: number; /** Largest turn, in radians, the final straightening had to do. */ residual: number }

/** Recorded frames a second; the picture goes smoothly between them. */
export const FRAME_MS = 1000 / 120;
export const STRIDE = 7;
const SUBSTEPS = 3;
const DT = 1 / 360;
const GRAVITY = 5200;
/** The table's edge, where the dice turn back. */
const WALL = { x: 290, y: 190 };
/** From here the dice are helped onto their nearest face, and here every throw is over. */
const HELP_S = 0.62;
const END_S = 1.2;
/** All dice this slow (squared) and this flat: the throw is over, the last bit is laid down in `finish`. Waiting for less looks like a freeze. */
const CALM = { v: 900, w: 4, flat: 0.994 };
/** Resistance to turning as a share of mass times half diameter squared. */
const INERTIA: Record<DieKind, number> = { 4: 0.14, 6: 0.22, 8: 0.2, 10: 0.24, 12: 0.29, 20: 0.31 };

export const rotate = (q: Quat, v: Vec): Vec => {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
};
export const times = (a: Quat, b: Quat): Quat => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const unit = (q: Quat): Quat => {
  const l = 1 / Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
  return [q[0] * l, q[1] * l, q[2] * l, q[3] * l];
};
/** The shortest turn that takes the unit vector `a` to `b`. */
export const between = (a: Vec, b: Vec): Quat => {
  const d = dot(a, b);
  if (d < -0.999999) return Math.abs(a[0]) < 0.9 ? unit([...cross(a, [1, 0, 0]), 0]) : unit([...cross(a, [0, 1, 0]), 0]);
  return unit([...cross(a, b), 1 + d]);
};
/** Between two turns, the short way round. */
export const mix = (a: Quat, b: Quat, t: number): Quat => {
  const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -t : t;
  return unit([a[0] * (1 - t) + b[0] * s, a[1] * (1 - t) + b[1] * s, a[2] * (1 - t) + b[2] * s, a[3] * (1 - t) + b[3] * s]);
};

/** A die with rounded edges, `scale` its half diameter: a smaller body inside (`corners`) with a skin of `round` pixels around it. */
export interface Body { kind: DieKind; scale: number; faces: Face[]; corners: Vec[]; round: number; inradius: number }
/** A d4 is mostly corners: as wide as the others it looks a size smaller. */
const D4_SIZE = 1.2;
const bodies = new Map<string, Body>();
export function bodyOf(kind: DieKind, size: number): Body {
  const key = `${kind}/${size}`;
  let body = bodies.get(key);
  if (!body) {
    const scale = kind === 4 ? size * D4_SIZE : size;
    const faces = dieFaces(kind, scale);
    const inradius = dot(faces[0].n, faces[0].c);
    const round = inradius * (kind === 4 ? 0.16 : 0.12);
    const corners: Vec[] = [];
    for (const p of faces.flatMap((f) => f.pts)) {
      if (!corners.some((c) => { const d = sub(c, mul(p, 1 - round / inradius)); return dot(d, d) < 1e-6; })) corners.push(mul(p, 1 - round / inradius));
    }
    bodies.set(key, (body = { kind, scale, faces, corners, round, inradius }));
  }
  return body;
}
/** How high the middle of a die is when it just touches the table. */
export const support = (body: Body, q: Quat): number => body.round - Math.min(...body.corners.map((c) => rotate(q, c)[2]));

/** A d4 lies on the face of its number and shows it at the top corner; every other die shows the face on top. */
const side = (kind: DieKind) => (kind === 4 ? -1 : 1);
/** The face that counts in this position, and how far its middle still is from straight up (or down). */
export function shownFace(body: Body, q: Quat): { index: number; normal: Vec } {
  let index = 0, best = -2, normal: Vec = [0, 0, 1];
  body.faces.forEach((f, i) => {
    const n = mul(rotate(q, f.n), side(body.kind));
    if (n[2] > best) { best = n[2]; index = i; normal = n; }
  });
  return { index, normal };
}

/** The die's own symmetry that carries face `from` onto face `to`. */
function symmetry(body: Body, from: number, to: number): Quat {
  const a = body.faces[from], b = body.faces[to];
  const lay = between(a.n, b.n);
  const arm = norm(rotate(lay, sub(a.pts[0], a.c)));
  for (const p of b.pts) {
    const arm2 = norm(sub(p, b.c));
    // Half a turn has no shortest way from `between`; about the face's own middle it is simply the normal.
    const turn: Quat = dot(arm, arm2) < -0.999999 ? [...b.n, 0] : between(arm, arm2);
    const s = times(turn, lay);
    if (body.corners.every((c) => { const r = rotate(s, c); return body.corners.some((o) => { const d = sub(o, r); return dot(d, d) < 0.01; }); })) return s;
  }
  throw new Error('no symmetry');
}

interface Start { p: Vec; v: Vec; q: Quat; w: Vec }
/** How the handful leaves the hand: from below, a little from the left, side by side, each with its own tumble. */
function launch(count: number, scale: number, random: () => number): Start[] {
  const around = () => random() * 2 - 1;
  const dir = norm([0.42 + around() * 0.16, 0.9, 0]);
  const over: Vec = [-dir[1], dir[0], 0];
  const perRow = Math.min(5, Math.ceil(Math.sqrt(count * 1.3)));
  return Array.from({ length: count }, (_, i): Start => {
    const row = Math.floor(i / perRow), rows = Math.ceil(count / perRow);
    const inRow = Math.min(perRow, count - row * perRow);
    const back = -470 - (row - (rows - 1) / 2) * 2.3 * scale + around() * 8;
    const aside = ((i % perRow) - (inRow - 1) / 2) * 2.25 * scale + around() * 4;
    const speed = 780 + around() * 90;
    // It rolls the way it flies, with a wobble.
    const spin = 15 + random() * 8;
    return {
      p: [dir[0] * back + over[0] * aside, dir[1] * back + over[1] * aside, 105 + random() * 60],
      v: [dir[0] * speed - over[0] * aside * 0.5, dir[1] * speed - over[1] * aside * 0.5, 130 + random() * 190],
      q: unit([around(), around(), around(), around() || 1]),
      w: [-dir[1] * spin + around() * 7, dir[0] * spin + around() * 7, around() * 9],
    };
  });
}

/** Pulls a slow die onto its nearest face, harder towards the end; returns the turn to add to its spin. */
function help(body: Body, q: Quat, seconds: number): Vec {
  const t = Math.max(0, Math.min(1, (seconds - HELP_S) / (END_S - HELP_S)));
  if (t === 0) return [0, 0, 0];
  return mul(cross(shownFace(body, q).normal, [0, 0, 1]), 9 * t);
}

/** Turns a simulated run into the finished throw: nothing under the table, flat at the end, the server's faces on top. */
function finish(dice: readonly Pick<PlannedDie, 'face'>[], body: readonly Body[], raw: number[], hits: Hit[]): Throw {
  const n = dice.length, width = n * STRIDE, recorded = raw.length / width;
  const BLEND = 10;
  const count = recorded + BLEND;
  const frames = new Float32Array(count * width);
  let residual = 0;
  for (let d = 0; d < n; d++) {
    const at = (f: number) => f * width + d * STRIDE;
    const end = at(recorded - 1);
    const q1 = raw.slice(end + 3, end + 7) as Quat;
    const shown = shownFace(body[d], q1);
    const flat = times(between(shown.normal, [0, 0, 1]), q1);
    residual = Math.max(residual, Math.acos(Math.min(1, shown.normal[2])));
    const s = symmetry(body[d], dice[d].face, shown.index);
    for (let f = 0; f < count; f++) {
      const from = at(Math.min(f, recorded - 1));
      const k = Math.max(0, (f - recorded + 1) / BLEND);
      let q = raw.slice(from + 3, from + 7) as Quat;
      if (k > 0) q = mix(q, flat, k * k * (3 - 2 * k));
      const low = support(body[d], q);
      const z = k > 0 ? low : Math.max(raw[from + 2], low);
      frames.set([raw[from], raw[from + 1], z, ...times(q, s)], at(f));
    }
  }
  return { frames, count, hits, settledMs: (count - 1) * FRAME_MS, residual };
}

/** Our own small solver. Dice knock each other as balls, the table is met with every rounded corner. */
export function throwDice(dice: readonly PlannedDie[], seed: string, scale: number): Throw {
  const random = seeded(`throw/${seed}`);
  const body = dice.map((d) => bodyOf(d.kind, scale));
  const state = launch(dice.length, scale, random);
  const reach = body.map(ballOf);
  const lastHit = dice.map(() => -1);
  const hits: Hit[] = [];
  const raw: number[] = [];
  const knock = (i: number, seconds: number, speed: number) => {
    if (speed < 90 || seconds - lastHit[i] < 0.04) return;
    lastHit[i] = seconds;
    hits.push({ ms: seconds * 1000, force: Math.min(1, speed / 1100) });
  };
  const record = () => { for (const s of state) raw.push(...s.p, ...s.q); };
  record();
  let calm = 0;
  for (let step = 1; step * DT <= END_S; step++) {
    const seconds = step * DT;
    state.forEach((s, i) => {
      const b = body[i];
      const invI = 1 / (INERTIA[b.kind] * b.scale * b.scale);
      s.v[2] -= GRAVITY * DT;
      const arms = s.p[2] > reach[i] ? [] : b.corners.map((c) => { const r = rotate(s.q, c); r[2] -= b.round; return r; }).filter((r) => s.p[2] + r[2] < 0.05);
      // A few rounds over all touching corners, so that an edge and a face carry the die evenly.
      for (let round = 0; round < 5 && arms.length; round++) {
        for (const r of arms) {
          const c: Vec = [s.v[0] + s.w[1] * r[2] - s.w[2] * r[1], s.v[1] + s.w[2] * r[0] - s.w[0] * r[2], s.v[2] + s.w[0] * r[1] - s.w[1] * r[0]];
          if (c[2] >= 0) continue;
          const bounce = round === 0 && c[2] < -110 ? 0.5 : 0;
          const push = (-(1 + bounce) * c[2]) / (1 + invI * (r[0] * r[0] + r[1] * r[1]));
          if (round === 0) knock(i, seconds, -c[2]);
          const slide = Math.sqrt(c[0] * c[0] + c[1] * c[1]);
          const t: Vec = slide > 1e-6 ? [-c[0] / slide, -c[1] / slide, 0] : [0, 0, 0];
          const rt = cross(r, t);
          const rub = Math.min(0.42 * push, slide / (1 + invI * dot(rt, rt)));
          const j: Vec = [t[0] * rub, t[1] * rub, push];
          const turn = cross(r, j);
          for (let a = 0; a < 3; a++) { s.v[a] += j[a]; s.w[a] += turn[a] * invI; }
        }
      }
      const pull = help(b, s.q, seconds);
      const late = seconds > HELP_S;
      const slow = late ? 0.955 : arms.length ? 0.993 : 0.9995;
      for (let a = 0; a < 3; a++) s.w[a] = (s.w[a] + pull[a]) * slow;
      if (arms.length && late) { s.v[0] *= 0.98; s.v[1] *= 0.98; }
      for (let a = 0; a < 3; a++) s.p[a] += s.v[a] * DT;
      const h = DT / 2;
      s.q = unit([
        s.q[0] + h * (s.w[0] * s.q[3] + s.w[1] * s.q[2] - s.w[2] * s.q[1]),
        s.q[1] + h * (s.w[1] * s.q[3] + s.w[2] * s.q[0] - s.w[0] * s.q[2]),
        s.q[2] + h * (s.w[2] * s.q[3] + s.w[0] * s.q[1] - s.w[1] * s.q[0]),
        s.q[3] - h * (s.w[0] * s.q[0] + s.w[1] * s.q[1] + s.w[2] * s.q[2]),
      ]);
      // The walls stop only what flies outwards: the dice come in from outside.
      (['x', 'y'] as const).forEach((side, a) => { if (Math.abs(s.p[a]) > WALL[side] && s.p[a] * s.v[a] > 0) s.v[a] *= -0.4; });
    });
    // Two dice never come closer than two balls around them: no corner can enter the other one.
    for (let round = 0; round < 3; round++) {
      for (let i = 0; i < state.length; i++) for (let k = i + 1; k < state.length; k++) {
        const a = state[i], b = state[k];
        const d = sub(b.p, a.p);
        // Towards the end dice move apart sideways only, so that none is left lying on another.
        if (seconds > HELP_S) d[2] = 0;
        const far = dot(d, d), room = reach[i] + reach[k];
        if (far >= room * room || far === 0) continue;
        const l = Math.sqrt(far), n = mul(d, 1 / l);
        const apart = Math.min((room - l) * 0.5, seconds > HELP_S ? 0.7 : room);
        const speed = dot(sub(a.v, b.v), n);
        if (speed > 0) {
          knock(i, seconds, speed);
          for (let x = 0; x < 3; x++) { a.v[x] -= n[x] * speed * 0.75; b.v[x] += n[x] * speed * 0.75; }
        }
        for (let x = 0; x < 3; x++) { a.p[x] -= n[x] * apart; b.p[x] += n[x] * apart; }
      }
    }
    state.forEach((s, i) => { if (s.p[2] < reach[i]) s.p[2] = Math.max(s.p[2], support(body[i], s.q)); });
    if (step % SUBSTEPS === 0) record();
    const still = state.every((s, i) => dot(s.v, s.v) < CALM.v && dot(s.w, s.w) < CALM.w && shownFace(body[i], s.q).normal[2] > CALM.flat);
    calm = still ? calm + 1 : 0;
    if (calm > 4 && step % SUBSTEPS === 0) break;
  }
  return finish(dice, body, raw, hits);
}
/** The ball around a die that no part of it leaves. */
const ballOf = (b: Body): number => b.scale * (1 - b.round / b.inradius) + b.round;
