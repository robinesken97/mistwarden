// What the dice do from the throw until they are in the log, as a pure function of the roll and the time: thrown, a breath of rest,
// lifted and turned to the viewer, held alive, flown into the log. No moment of it stands still.
import { keptD20 } from '@/utils/rollKinds';
import type { DiceRollBreakdown } from '@/types';
import { restPose, type DieKind, type Vec, add, mul, norm, sub, dot } from './geometry';
import { planRoll, type PlannedDie, type RollTerm } from './plan';
import { between, bodyOf, FRAME_MS, mix, rotate, STRIDE, times, type Quat, type Throw } from './throw';

/** A die lifts this long after it has come to lie, whatever the others still do. */
const REST_MS = 60;
export const LIFT_MS = 300;
/** Lifting, turning and breathing together. */
const SHOW_MS = 850;
const FLY_MS = 330;
/** The dice leave for the log one after the other, the one nearest to it first. Many leave closer together, */
const LEAVE_MS = 30, LEAVE_ALL_MS = 400;
/** and begin earlier: the last one always leaves this long after the show. */
const LAST_MS = 70;
/** The camera looks down at a slant, so that a bounce is seen and the table lies flat. */
export const TILT = (24 * Math.PI) / 180;
export const DISTANCE = 950;
/** Below this width the whole table is drawn smaller. */
export const FULL_WIDTH = 620;
const PER_ROW = 5;

export interface ShownDie extends PlannedDie { kept: boolean }
/** `crit` and `fumble`: the one kept d20 shows 20 or 1. */
export interface Show { dice: ShownDie[]; seed: string; scale: number; mood: 'crit' | 'fumble' | null }
export interface Look {
  p: Vec; q: Quat; size: number; alpha: number;
  /** 0 to 1: how far the golden light of a 20 or the dark and the crack of a 1 are. */
  glow: number; dark: number;
}

/** The dice of a roll, or null where nothing is thrown (see planRoll). */
export function showOf(breakdown: DiceRollBreakdown | undefined, seed: string): Show | null {
  const rolls = (breakdown?.rolls ?? []) as (RollTerm & { kept?: number[] })[];
  const plan = planRoll(rolls);
  if (!plan) return null;
  const kept = rolls.flatMap((term) => {
    const left = term.kept?.slice();
    return (term.type === 'dice' && term.results ? term.results : []).flatMap((result) => {
      const at = left ? left.indexOf(result) : 0;
      if (left && at >= 0) left.splice(at, 1);
      // A d100 is thrown as two dice.
      return Array.from({ length: term.sides === 100 ? 2 : 1 }, () => at >= 0);
    });
  });
  const d20 = keptD20(breakdown);
  return {
    dice: plan.map((die, i) => ({ ...die, kept: kept[i] ?? true })), seed,
    scale: plan.length <= 2 ? 46 : plan.length <= 8 ? 40 : 33,
    mood: d20 === 20 ? 'crit' : d20 === 1 ? 'fumble' : null,
  };
}

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t); };
const about = (axis: Vec, a: number): Quat => [...mul(axis, Math.sin(a / 2)), Math.cos(a / 2)];
const toward = (a: Vec, b: Vec, t: number): Vec => add(a, mul(sub(b, a), t));

const BACK: Vec = [0, -Math.sin(TILT), Math.cos(TILT)];
const UP: Vec = [0, Math.cos(TILT), Math.sin(TILT)];
export const CAMERA: Vec = mul(BACK, DISTANCE);
/** The point `near` pixels in front of the table's middle that stands on the screen at (x, y), y down. */
const onScreen = (x: number, y: number, near: number): Vec => {
  const k = (DISTANCE - near) / DISTANCE;
  return add(mul(BACK, near), add([x * k, 0, 0], mul(UP, -y * k)));
};

/** How far a die with few sides leans, in radians, so that it still shows a body. */
const LEAN: Record<DieKind, number> = { 4: 0.1, 6: 0.2, 8: 0.1, 10: 0.08, 12: 0.05, 20: 0 };
/** The number upright and facing the camera from where the die is. */
function facing(die: PlannedDie, scale: number, p: Vec): Quat {
  const faces = bodyOf(die.kind, scale).faces;
  const lean = LEAN[die.kind];
  const look = times(between([0, 0, 1], norm(sub(CAMERA, p))), times(about([1, 0, 0], lean), about([0, 1, 0], lean * 0.9)));
  if (die.kind !== 4) {
    const pose = restPose(faces[die.face]);
    return times(look, times(about([0, 0, 1], pose.gz), about(pose.axis, pose.ang)));
  }
  // A d4 turns one of its sides, the rolled number at the corner on top, which leans a little towards the viewer.
  const front = faces[die.face === 0 ? 1 : 0];
  const corner = front.pts.find((c) => dot(c, faces[die.face].n) < 0) as Vec;
  const v = norm(sub(corner, front.c));
  const turn = between(front.n, [0, 0, 1]);
  return times(look, times(about([1, 0, 0], 0.4), times(between(rotate(turn, v), [0, 1, 0]), turn)));
}

/** Where each die is held up: rows of five, filled in the order the dice lie in, so that none crosses another. */
function places(show: Show, thrown: Throw): { x: number; y: number }[] {
  const n = show.dice.length, last = (thrown.count - 1) * n * STRIDE;
  const at = show.dice.map((_, i) => ({ i, x: thrown.frames[last + i * STRIDE], y: thrown.frames[last + i * STRIDE + 1] }));
  const rows = Math.ceil(n / PER_ROW), perRow = Math.ceil(n / rows), gap = show.scale * (n <= 2 ? 3.4 : 2.5);
  const out: { x: number; y: number }[] = [];
  at.sort((a, b) => b.y - a.y);
  for (let row = 0; row < rows; row++) {
    const line = at.slice(row * perRow, (row + 1) * perRow).sort((a, b) => a.x - b.x);
    line.forEach((die, k) => { out[die.i] = { x: (k - (line.length - 1) / 2) * gap, y: (row - (rows - 1) / 2) * gap }; });
  }
  return out;
}

/** When die `i` has come to lie: from then on it moves less than a quarter of a pixel a frame. */
function lies({ frames, count }: Throw, n: number, i: number, scale: number): number {
  const still = (k: number) => {
    const a = (k * n + i) * STRIDE, b = a - n * STRIDE, d = (c: number) => frames[a + c] - frames[b + c];
    return Math.hypot(d(0), d(1), d(2)) + Math.hypot(d(3), d(4), d(5), d(6)) * 2 * scale < 0.25;
  };
  let k = count - 1;
  while (k > 0 && still(k)) k--;
  return k * FRAME_MS;
}

export interface Played {
  show: Show; thrown: Throw; places: { x: number; y: number }[];
  /** When each die lifts, and the last of them. */
  lifts: number[]; liftAt: number;
  /** When the first one leaves and the last one is gone. */
  leaveAt: number; endAt: number;
}
export function playOf(show: Show, thrown: Throw): Played {
  const n = show.dice.length;
  const lifts = show.dice.map((_, i) => lies(thrown, n, i, show.scale) + REST_MS);
  const liftAt = Math.max(...lifts), last = liftAt + SHOW_MS + (n > 1 ? LAST_MS : 0);
  return { show, thrown, places: places(show, thrown), lifts, liftAt, leaveAt: last - stagger(n) * (n - 1), endAt: last + FLY_MS };
}
const stagger = (n: number) => Math.min(LEAVE_MS, LEAVE_ALL_MS / Math.max(1, n - 1));

/** Die `i` at `ms`; `target` is where the log is, from the middle of the dice, in pixels with y down. */
export function lookAt(play: Played, i: number, ms: number, target: { x: number; y: number }): Look {
  const { show, thrown, lifts, leaveAt } = play;
  const die = show.dice[i], n = show.dice.length, f = thrown.frames;
  const t = Math.max(0, Math.min(thrown.count - 1, ms / FRAME_MS)), k = Math.floor(t), part = t - k;
  const a = k * n * STRIDE + i * STRIDE, b = Math.min(thrown.count - 1, k + 1) * n * STRIDE + i * STRIDE;
  const p: Vec = [0, 1, 2].map((c) => f[a + c] + (f[b + c] - f[a + c]) * part) as Vec;
  const q = mix([f[a + 3], f[a + 4], f[a + 5], f[a + 6]], [f[b + 3], f[b + 4], f[b + 5], f[b + 6]], part);
  const look: Look = { p, q, size: 1, alpha: clamp(ms / 70), glow: 0, dark: 0 };
  const shown = ms - lifts[i];
  if (show.mood === 'fumble' && die.kept) look.dark = smooth((shown + REST_MS) / 260);
  if (shown <= 0) return look;

  const alone = n <= 2;
  const up = smooth(shown / LIFT_MS);
  const near = (die.kept ? (alone ? 210 : 120) : 46);
  const place = onScreen(play.places[i].x, play.places[i].y, near);
  // Breathing: a slow swell and sway, each die a little later than the one before.
  const swell = Math.sin((shown / 1000) * 5.2 + i * 0.5) * up;
  const held = add(place, mul(BACK, swell * 5));
  look.p = toward(p, held, up);
  const sway = times(about([0, 1, 0], swell * 0.07), about([1, 0, 0], Math.cos((shown / 1000) * 4.1 + i * 0.5) * 0.05 * up));
  look.q = mix(q, times(sway, facing(die, show.scale, held)), up);
  look.size = 1 + up * (die.kept ? (alone ? 0.12 : 0) : -0.18);
  if (!die.kept) look.alpha = 1 - 0.68 * up;
  if (show.mood === 'crit' && die.kept) look.glow = smooth(shown / 160) * (1 - 0.75 * smooth((shown - 260) / 600));

  if (ms <= leaveAt) return look;
  const far = (k: number) => Math.hypot(play.places[k].x - target.x, play.places[k].y - target.y);
  const mine = far(i), before = play.places.filter((_, k) => far(k) < mine || (far(k) === mine && k < i)).length;
  const going = ms - leaveAt - before * stagger(n);
  if (going <= 0) return look;
  const g = clamp(going / FLY_MS);
  if (!die.kept) { look.alpha *= 1 - clamp(g * 2.5); return look; }
  // Off slowly, in fast, on a low bow.
  const e = g * g * (1.9 - 0.9 * g);
  const goal = onScreen(target.x, target.y, near * 0.5);
  look.p = add(toward(held, goal, e), mul(UP, Math.sin(Math.PI * e) * 46));
  look.q = times(about([0, 0, 1], e * 2.2), look.q);
  look.size *= 1 - 0.72 * e;
  look.alpha = 1 - smooth((g - 0.86) / 0.14);
  look.glow *= 1 - g;
  return look;
}
