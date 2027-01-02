// The server's result lies on top in every throw, no die goes through the table or another one, and the show turns it to the viewer.
import { describe, expect, it } from 'vitest';
import type { DiceRollBreakdown } from '@/types';
import { rollDice } from '@/utils/dice-parser';
import { cross, dot, norm, sub, type DieKind, type Vec } from '../geometry';
import { bodyOf, FRAME_MS, rotate, shownFace, STRIDE, support, throwDice, type Body, type Quat, type Throw } from '../show/throw';
import { CAMERA, lookAt, playOf, showOf, type Show } from '../show/timeline';
import { loadCannon, throwWithCannon } from '@/pages/dev/diceMotion/cannon';

const KINDS: DieKind[] = [4, 6, 8, 10, 12, 20];
const SEEDS = 200;
const made = (sides: number, values: number[], seed: string): Show =>
  showOf({ rolls: [{ type: 'dice', sides, results: values, sign: 1 }], modifier: 0 } as unknown as DiceRollBreakdown, seed)!;
const pose = (t: Throw, n: number, frame: number, i: number): { p: Vec; q: Quat } => {
  const a = (frame * n + i) * STRIDE;
  return { p: [...t.frames.slice(a, a + 3)] as Vec, q: [...t.frames.slice(a + 3, a + 7)] as Quat };
};
/** How many pixels two equal dice stand inside each other, by separating axes: the sides of both and every pair of their edges. */
function inside(body: Body, a: { p: Vec; q: Quat }, b: { p: Vec; q: Quat }): number {
  const apart = sub(b.p, a.p);
  if (Math.hypot(...apart) > 2 * body.scale * 1.8) return 0;
  const corners = [a, b].map((d) => body.corners.map((c) => rotate(d.q, c)));
  let least = Infinity;
  const along = (axis: Vec) => {
    const far = dot(axis, apart) < 0 ? [-axis[0], -axis[1], -axis[2]] as Vec : axis;
    const room = dot(far, apart) - Math.max(...corners[0].map((c) => dot(c, far))) + Math.min(...corners[1].map((c) => dot(c, far))) - 2 * body.round;
    least = Math.min(least, -room);
    return least <= 0;
  };
  const edges = [a, b].map((d) => body.faces.flatMap((f) => f.pts.map((c, i) => norm(rotate(d.q, sub(f.pts[(i + 1) % f.pts.length], c))))));
  if (along(norm(apart)) || [a, b].some((d) => body.faces.some((f) => along(rotate(d.q, f.n))))) return 0;
  for (const e of edges[0]) for (const g of edges[1]) { const axis = cross(e, g); if (Math.hypot(...axis) > 0.01 && along(norm(axis))) return 0; }
  return least;
}

const cannon = await loadCannon();
const WAYS: [string, ((show: Show) => Throw) | null][] = [
  ['A, own motion', (s) => throwDice(s.dice, s.seed, s.scale)],
  // Only where VITE_DICE_PHYSICS names the package (see cannon.ts).
  ['B, physics package', cannon && ((s) => throwWithCannon(cannon, s.dice, s.seed, s.scale))],
];

for (const [name, make] of WAYS) describe.skipIf(!make)(name, () => {
  for (const kind of KINDS) it(`d${kind}: the result is on top, above the table, in ${SEEDS} throws`, () => {
    let worst = 0;
    for (let s = 0; s < SEEDS; s++) {
      const value = (s % kind) + 1;
      const show = made(kind, [value], `seed-${s}`), body = bodyOf(kind, show.scale), t = make!(show);
      const end = pose(t, 1, t.count - 1, 0);
      const top = shownFace(body, end.q);
      expect(show.dice[0].labels[top.index]).toBe(String(value));
      expect(top.normal[2]).toBeGreaterThan(0.9999);
      expect(end.p[2]).toBeCloseTo(support(body, end.q), 0);
      expect(t.settledMs).toBeLessThanOrEqual(1300);
      for (let f = 0; f < t.count; f++) { const at = pose(t, 1, f, 0); worst = Math.max(worst, support(body, at.q) - at.p[2]); }
    }
    expect(worst).toBeLessThan(1.5);
  }, 120_000);

  it('many dice: every result on top and none inside another at rest', () => {
    let deepest = 0;
    for (const [count, sides] of [[2, 20], [8, 6], [20, 6], [20, 20], [12, 4]] as [number, DieKind][]) for (let s = 0; s < 25; s++) {
      const values = Array.from({ length: count }, (_, i) => ((i * 7 + s) % sides) + 1);
      const show = made(sides, values, `many-${s}`), body = bodyOf(sides, show.scale), t = make!(show);
      const at = values.map((_, i) => pose(t, count, t.count - 1, i));
      at.forEach((die, i) => expect(show.dice[i].labels[shownFace(body, die.q).index]).toBe(String(values[i])));
      for (let i = 0; i < count; i++) for (let j = 0; j < i; j++) deepest = Math.max(deepest, inside(body, at[i], at[j]));
    }
    expect(deepest).toBeLessThan(1);
  }, 120_000);

  it('the same roll is the same throw', () => {
    const show = made(6, [1, 2, 3, 4, 5, 6], 'again');
    expect(make!(show)).toEqual(make!(show));
  });
});

describe('the show', () => {
  it('turns every result to the viewer, apart from the others, and is over in 2.6 seconds', () => {
    for (const kind of KINDS) for (const count of [1, 8, 20]) {
      const values = Array.from({ length: count }, (_, i) => (i % kind) + 1);
      const show = made(kind, values, `turn-${kind}`), play = playOf(show, throwDice(show.dice, show.seed, show.scale));
      expect(play.endAt).toBeLessThanOrEqual(2600);
      const body = bodyOf(kind, show.scale);
      const looks = values.map((_, i) => lookAt(play, i, play.leaveAt - 100, { x: -400, y: 200 }));
      looks.forEach((look, i) => {
        const face = body.faces[show.dice[i].face];
        const facing = dot(rotate(look.q, face.n), norm(sub(CAMERA, look.p)));
        // A d4 shows one of its sides, never the one its result stands on.
        if (kind === 4) expect(facing).toBeLessThan(0); else expect(facing).toBeGreaterThan(0.93);
      });
      for (let i = 0; i < count; i++) for (let j = 0; j < i; j++) expect(inside(body, looks[i], looks[j])).toBe(0);
    }
  });

  it('never stands still from the throw to the log', () => {
    const show = made(20, [13], 'still'), play = playOf(show, throwDice(show.dice, show.seed, show.scale));
    let still = 0, most = 0, before = lookAt(play, 0, 0, { x: 0, y: 0 });
    for (let ms = FRAME_MS * 2; ms < play.endAt; ms += FRAME_MS * 2) {
      const now = lookAt(play, 0, ms, { x: -400, y: 200 });
      const moved = Math.hypot(...sub(now.p, before.p)) + Math.hypot(...now.q.map((v, k) => v - before.q[k])) * show.scale;
      still = moved < 0.05 ? still + FRAME_MS * 2 : 0;
      most = Math.max(most, still);
      before = now;
    }
    expect(most).toBeLessThan(150);
  });

  it('knows the kept die, a 20 and a 1', () => {
    const values = [7, 19];
    const two = showOf(rollDice('2d20kh1+5', () => (values.shift()! - 0.5) / 20), 'x');
    expect(two?.dice.map((d) => d.kept)).toEqual([false, true]);
    expect(made(20, [20], 'x').mood).toBe('crit');
    expect(made(20, [1], 'x').mood).toBe('fumble');
    expect(made(20, [12], 'x').mood).toBeNull();
  });
});
