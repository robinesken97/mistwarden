// Variant B of /dev/dice-motion: the same throw worked out by the physics package cannon-es (MIT, 0.20.0), where the dice meet with their
// real faces and edges. The package is NOT part of the project: it is loaded from the address in VITE_DICE_PHYSICS, which only the
// comparison's own server sets.
import { seeded, type PlannedDie } from '@/dice/plan';
import { ballOf, bodyOf, CALM, END_S, finish, GRAVITY, help, HELP_S, launch, shownFace, WALL, type Body, type Hit, type Quat, type Throw } from '@/dice/show/throw';
import { dot, sub, type Vec } from '@/dice/geometry';

interface V3 { x: number; y: number; z: number; set(x: number, y: number, z: number): void }
interface CBody { position: V3; velocity: V3; angularVelocity: V3; quaternion: { x: number; y: number; z: number; w: number; set(x: number, y: number, z: number, w: number): void }; addEventListener(type: 'collide', cb: (e: { contact: { getImpactVelocityAlongNormal(): number } }) => void): void }
/** The few parts of cannon-es used here. */
export interface Cannon {
  Vec3: new (x: number, y: number, z: number) => V3;
  World: new (o: object) => { addBody(b: CBody): void; step(dt: number): void; solver: { iterations: number }; defaultContactMaterial: { friction: number; restitution: number; contactEquationStiffness: number; contactEquationRelaxation: number } };
  Body: new (o: object) => CBody;
  Plane: new () => object;
  ConvexPolyhedron: new (o: { vertices: V3[]; faces: number[][] }) => object;
}

export const loadCannon = async (): Promise<Cannon | null> => {
  const from = import.meta.env.VITE_DICE_PHYSICS as string | undefined;
  return from ? ((await import(/* @vite-ignore */ from)) as Cannon) : null;
};

export function throwWithCannon(C: Cannon, dice: readonly PlannedDie[], seed: string, scale: number): Throw {
  const DT = 1 / 360, SUBSTEPS = 3;
  const body: Body[] = dice.map((d) => bodyOf(d.kind, scale));
  const world = new C.World({ gravity: new C.Vec3(0, 0, -GRAVITY) });
  world.solver.iterations = 12;
  Object.assign(world.defaultContactMaterial, { friction: 0.2, restitution: 0.42, contactEquationStiffness: 5e7, contactEquationRelaxation: 3 });
  world.addBody(new C.Body({ mass: 0, shape: new C.Plane() }));
  const hits: Hit[] = [];
  let seconds = 0;
  const bodies = launch(dice.length, scale, seeded(`throw/${seed}`)).map((s, i) => {
    const corners: Vec[] = [];
    const at = (p: Vec) => { let k = corners.findIndex((c) => dot(sub(c, p), sub(c, p)) < 1e-6); if (k < 0) k = corners.push(p) - 1; return k; };
    const faces = body[i].faces.map((f) => f.pts.map(at));
    const b = new C.Body({ mass: 1, shape: new C.ConvexPolyhedron({ vertices: corners.map((c) => new C.Vec3(...c)), faces }), linearDamping: 0.02, angularDamping: 0.08 });
    b.position.set(...s.p);
    // It loses more on the way than our own solver, so it is thrown a little harder.
    b.velocity.set(s.v[0] * 1.18, s.v[1] * 1.18, s.v[2]);
    b.quaternion.set(...s.q);
    b.angularVelocity.set(...s.w);
    let last = -1;
    b.addEventListener('collide', (e) => {
      const speed = Math.abs(e.contact.getImpactVelocityAlongNormal());
      if (speed < 90 || seconds - last < 0.04) return;
      last = seconds;
      hits.push({ ms: seconds * 1000, force: Math.min(1, speed / 1100) });
    });
    world.addBody(b);
    return b;
  });
  const raw: number[] = [];
  const turnOf = (b: CBody): Quat => [b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w];
  const record = () => { for (const b of bodies) raw.push(b.position.x, b.position.y, b.position.z, ...turnOf(b)); };
  record();
  let calm = 0;
  for (let step = 1; step * DT <= END_S; step++) {
    seconds = step * DT;
    world.step(DT);
    bodies.forEach((b, i) => {
      const pull = help(body[i], turnOf(b), seconds);
      const v = b.velocity, w = b.angularVelocity, late = seconds > HELP_S ? 0.955 : 1;
      w.set((w.x + pull[0]) * late, (w.y + pull[1]) * late, (w.z + pull[2]) * late);
      if (late < 1) v.set(v.x * 0.98, v.y * 0.98, v.z);
      if (Math.abs(b.position.x) > WALL.x && b.position.x * v.x > 0) v.set(v.x * -0.4, v.y, v.z);
      if (Math.abs(b.position.y) > WALL.y && b.position.y * v.y > 0) v.set(v.x, v.y * -0.4, v.z);
    });
    // None is left lying on another one: towards the end they move apart sideways, as in variant A.
    if (seconds > HELP_S) for (let i = 0; i < bodies.length; i++) for (let k = i + 1; k < bodies.length; k++) {
      const a = bodies[i], b = bodies[k];
      const x = b.position.x - a.position.x, y = b.position.y - a.position.y, far = Math.hypot(x, y), room = ballOf(body[i]) + ballOf(body[k]);
      if (far >= room || far === 0) continue;
      const by = Math.min((room - far) * 0.5, 0.7) / far;
      a.position.set(a.position.x - x * by, a.position.y - y * by, a.position.z);
      b.position.set(b.position.x + x * by, b.position.y + y * by, b.position.z);
    }
    if (step % SUBSTEPS === 0) record();
    const still = bodies.every((b, i) => b.velocity.x ** 2 + b.velocity.y ** 2 < CALM.v && b.angularVelocity.x ** 2 + b.angularVelocity.y ** 2 < CALM.w && shownFace(body[i], turnOf(b)).normal[2] > CALM.flat);
    calm = still ? calm + 1 : 0;
    if (calm > 4 && step % SUBSTEPS === 0) break;
  }
  return finish(dice, body, raw, hits);
}
