// ============================================
// The visibility rule
//
// One place that decides how much of a point a viewer can make out. The
// server uses it to decide which tokens to send a player; the client uses it
// to decide what to draw and which doors to show. It is the same file, byte
// for byte, in backend/src/utils and frontend/src/utils; a backend test fails
// if the two copies drift. Pure: the point-in-polygon test is injected, so
// neither side depends on the other's raycaster.
//
// In order: walls first, always. Nothing outside a viewer's line of sight is
// seen, lit or not. Then Global Illumination: everything in sight is bright.
// Then darkvision and light, adding up the way the coverage mask draws them:
// dim + dim is bright, and darkvision in dim light is bright. A viewer's own
// square always counts as dim: you know where you stand.
//
// Magical darkness (the Darkness spell, an area with effect `magicalDarkness`)
// is the exception to "darkvision and light add up": darkvision cannot see
// through it and nonmagical light cannot illuminate it. So inside it neither
// Global Illumination, darkvision nor any light counts, a light whose centre
// lies in it is smothered, and darkvision does not reach a point whose line
// from the viewer crosses it. Walls and the viewer's own square still count.
//
// Fog (a heavily obscured area, effect `heavilyObscured`: Fog Cloud, Cloudkill)
// blocks vision entirely (SRD 5.1), as a wall does: a viewer does not see a
// point whose line from it crosses fog, either end included, however bright it
// is and whatever its darkvision or truesight. Only blindsight, which is not
// sight, reaches through, and the viewer's own square still counts as dim.
// Light is not stopped by it.
// ============================================

/** Coverage-mask alpha for bright light. */
export const BRIGHT = 1.0;
/** Coverage-mask alpha for dim light, and for darkness within darkvision. */
export const DIM = 0.5;

export interface RulePoint {
  x: number;
  y: number;
}

export interface RulePolygon {
  points: RulePoint[];
}

/** Whether a point lies inside a polygon; supplied by the caller's raycaster. */
export type InsideFn = (p: RulePoint, poly: RulePolygon) => boolean;

export interface Viewer {
  cx: number;
  cy: number;
  /** Line of sight, bounded by walls only, never by the sight radius. */
  sight: RulePolygon;
  /** How far the viewer makes things out unlit, in px. 0 means none. */
  darkvisionPx: number;
  /** Half the viewer's own footprint, in px. */
  selfPx: number;
  /** Blindsight, in px: sees through walls within it. Absent or 0 means none. */
  blindsightPx?: number;
  /** Truesight, in px: sees in the dark, in magical darkness and invisible creatures, within it and in line of sight. */
  truesightPx?: number;
  /** Sees invisible creatures it has in line of sight and could otherwise see. */
  seesInvisible?: boolean;
  /** Its darkvision works in magical darkness. */
  ignoresDark?: boolean;
}

export interface Lit {
  cx: number;
  cy: number;
  /** What the light reaches: bounded by walls and by its dim radius. */
  reach: RulePolygon;
  brightPx: number;
  dimPx: number;
}

export type Tier = 'bright' | 'dim' | 'dark';

/** What a map's areas do to sight (areaGeometry.ts sightTest); absent where the map has neither darkness nor fog. */
export interface DarkFn {
  /** Whether a point lies in magical darkness. */
  (p: RulePoint): boolean;
  /** Whether fog lies on the line between two points, either end included; absent where the map has none. */
  fogBetween?: (a: RulePoint, b: RulePoint) => boolean;
}

/** Spacing of the points tested along a line of sight for darkness, in px; areas are at least a square wide. */
const DARK_STEP_PX = 4;

/**
 * How far a token makes things out unlit, in grid squares: its own sight
 * (the sheet's darkvision, or the GM's number) or what the effects on it
 * give (`effectSightRadius`, a Darkvision spell), whichever reaches farther.
 * They never add up. 0 means none.
 */
export function sightSquares(given: { sightRadius?: unknown; effectSightRadius?: unknown; formSight?: FormSight | null }): number {
  const token = formSensed(given);
  const own = typeof token.sightRadius === 'number' && Number.isFinite(token.sightRadius) ? token.sightRadius : 0;
  const fromEffects = typeof token.effectSightRadius === 'number' && Number.isFinite(token.effectSightRadius) ? token.effectSightRadius : 0;
  return Math.max(0, own, fromEffects);
}

/** The special senses of the form a creature is in (Wild Shape, Polymorph), in grid squares; the server writes it (services/transform.ts). */
export interface FormSight { darkvision: number; blindsight: number; truesight: number; /** The GM's switch, set while the form lasts. */ ignoresMagicalDarkness?: boolean }

/**
 * `token` with the senses that count now. SRD 5.1, Wild Shape and Polymorph: in a form, the form's special senses stand in
 * place of the creature's own, so the token's are kept as they are and read over. What an effect gives (`effectSightRadius`) stays.
 */
export function formSensed<T extends { formSight?: FormSight | null }>(token: T): T {
  const form = token.formSight;
  if (!form) return token;
  return { ...token, formSight: undefined, sightRadius: form.darkvision, blindsightRadius: form.blindsight, truesightRadius: form.truesight, ignoresMagicalDarkness: form.ignoresMagicalDarkness === true };
}

/** The token fields a viewer's senses are read from. */
export interface SenseFields {
  sightRadius?: unknown;
  effectSightRadius?: unknown;
  formSight?: FormSight | null;
  blindsightRadius?: unknown;
  truesightRadius?: unknown;
  seesInvisible?: unknown;
  ignoresMagicalDarkness?: unknown;
}

const squaresOf = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);

/** What a token senses, as the viewer fields: the one place both sides read the token's sense fields, so they cannot drift. */
export function sensesOf(given: SenseFields, gridSize: number): Pick<Viewer, 'darkvisionPx' | 'blindsightPx' | 'truesightPx' | 'seesInvisible' | 'ignoresDark'> {
  const token = formSensed(given);
  return {
    darkvisionPx: sightSquares(token) * gridSize,
    blindsightPx: squaresOf(token.blindsightRadius) * gridSize,
    truesightPx: squaresOf(token.truesightRadius) * gridSize,
    seesInvisible: token.seesInvisible === true,
    ignoresDark: token.ignoresMagicalDarkness === true,
  };
}

function distance(p: RulePoint, o: { cx: number; cy: number }): number {
  return Math.hypot(p.x - o.cx, p.y - o.cy);
}

/** Whether fog keeps this viewer from seeing a point; its blindsight is not asked. */
export function fogHides(v: Pick<Viewer, 'cx' | 'cy'>, p: RulePoint, dark: DarkFn | undefined): boolean {
  return dark?.fogBetween?.({ x: v.cx, y: v.cy }, p) ?? false;
}

/** Whether the line from a viewer to a point passes through magical darkness, either end included. */
// shortcut: sampled every DARK_STEP_PX, not intersected; darkness thinner than that could slip through, an area is at least a square wide. Upgrade if one ever is not.
function crossesDarkness(v: Viewer, p: RulePoint, dark: DarkFn): boolean {
  const d = distance(p, v);
  const steps = Math.ceil(d / DARK_STEP_PX);
  for (let i = 0; i <= steps; i++) {
    const t = steps === 0 ? 0 : i / steps;
    if (dark({ x: v.cx + (p.x - v.cx) * t, y: v.cy + (p.y - v.cy) * t })) return true;
  }
  return false;
}

/**
 * Whether magical darkness around the viewer itself keeps it from seeing a point (SRD 5.1: from inside it nothing is seen,
 * in it or out), for a judgement of who sees whom (an attack, a Perception check). Truesight and blindsight within their
 * reach, and darkvision that ignores such darkness, see through it. Not asked by what the map draws or sends.
 */
export function darknessBlinds(v: Viewer, p: RulePoint, dark: DarkFn | undefined): boolean {
  if (!dark?.({ x: v.cx, y: v.cy })) return false;
  const d = distance(p, v);
  if (d <= v.selfPx || (!!v.truesightPx && d <= v.truesightPx) || (!!v.blindsightPx && d <= v.blindsightPx)) return false;
  return !(v.ignoresDark === true && d <= v.darkvisionPx);
}

/** Whether this viewer makes out a point in the dark by a sense of its own: darkvision (not through magical darkness, unless it ignores it) or truesight. */
function senses(v: Viewer, p: RulePoint, unlit: boolean, dark: DarkFn | undefined): boolean {
  const d = distance(p, v);
  if (v.truesightPx && v.truesightPx > 0 && d <= v.truesightPx) return true;
  if (!(v.darkvisionPx > 0 && d <= v.darkvisionPx)) return false;
  return v.ignoresDark === true || (!unlit && !(dark && crossesDarkness(v, p, dark)));
}

/** How well a point is seen by any of the viewers, given the lights and the map's magical darkness. */
export function tierAt(
  p: RulePoint,
  viewers: readonly Viewer[],
  lights: readonly Lit[],
  globalIllumination: boolean,
  inside: InsideFn,
  dark?: DarkFn
): Tier {
  const tier = sightTierAt(p, viewers, lights, globalIllumination, inside, dark);
  if (tier !== 'dark') return tier;
  // Blindsight is not sight: walls, light, magical darkness and fog do not matter.
  return viewers.some((v) => !!v.blindsightPx && v.blindsightPx > 0 && distance(p, v) <= v.blindsightPx) ? 'dim' : 'dark';
}

function sightTierAt(
  p: RulePoint,
  viewers: readonly Viewer[],
  lights: readonly Lit[],
  globalIllumination: boolean,
  inside: InsideFn,
  dark?: DarkFn
): Tier {
  const inSight = viewers.filter((v) => inside(p, v.sight));
  if (inSight.length === 0) return 'dark';
  const own = inSight.some((v) => distance(p, v) <= v.selfPx);
  const seeing = dark?.fogBetween ? inSight.filter((v) => !fogHides(v, p, dark)) : inSight;
  // Behind fog for all of them: a viewer's own square alone is left.
  if (seeing.length === 0) return own ? 'dim' : 'dark';
  const unlit = !!dark && dark(p);
  if (globalIllumination && !unlit) return 'bright';

  let alpha = 0;
  if (own || seeing.some((v) => senses(v, p, unlit, dark))) alpha += DIM;
  if (unlit) return alpha > 0 ? 'dim' : 'dark';
  for (const light of lights) {
    // Most lights of a large map are too far off to add anything: the distance is asked before darkness and walls.
    const d = distance(p, light);
    if (d > light.brightPx && d > light.dimPx) continue;
    if (dark && dark({ x: light.cx, y: light.cy })) continue;
    if (!inside(p, light.reach)) continue;
    alpha += d <= light.brightPx ? BRIGHT : d <= light.dimPx ? DIM : 0;
  }
  return alpha >= BRIGHT ? 'bright' : alpha > 0 ? 'dim' : 'dark';
}

/** Whether a point is seen at all. This is what decides if a token is sent. */
export function isSeen(
  p: RulePoint,
  viewers: readonly Viewer[],
  lights: readonly Lit[],
  globalIllumination: boolean,
  inside: InsideFn,
  dark?: DarkFn
): boolean {
  return tierAt(p, viewers, lights, globalIllumination, inside, dark) !== 'dark';
}

/**
 * Whether a viewer perceives an invisible creature at a point: it sees
 * invisible, or the point lies within its truesight or its blindsight (a
 * special sense, which the Invisible condition does not beat). Whether the
 * point is seen at all is isSeen's question, asked of these viewers alone.
 */
export function perceivesInvisible(v: Viewer, p: RulePoint): boolean {
  const d = distance(p, v);
  return v.seesInvisible === true || (!!v.truesightPx && d <= v.truesightPx) || (!!v.blindsightPx && d <= v.blindsightPx);
}

/** Whether a creature at a point is seen: an invisible one only by the viewers that perceive it. */
export function isSeenToken(
  p: RulePoint,
  invisible: boolean,
  viewers: readonly Viewer[],
  lights: readonly Lit[],
  globalIllumination: boolean,
  inside: InsideFn,
  dark?: DarkFn
): boolean {
  return isSeen(p, invisible ? viewers.filter((v) => perceivesInvisible(v, p)) : viewers, lights, globalIllumination, inside, dark);
}

/**
 * Whether a light a token carries counts for these viewers: always for a
 * token they control, otherwise while one of them has its bearer in line of
 * sight. A bearer in sight stands at the heart of its own light, so tierAt
 * sees it exactly then and it is sent; one out of sight is not sent, and its
 * light must not count either, or what it lights around a corner would let
 * a player follow it through walls. Walls alone decide this, so no light has
 * to be known first, and the browser, which holds only the tokens it is
 * sent, counts the same lights the server does. A bearer invisibility hides
 * (tokenMask.ts hiddenByInvisibility: invisible and not an ally) is "in
 * sight" only of the viewers that perceive it (perceivesInvisible): one that
 * is not sent shines for nobody. Nor does one behind fog (`dark`), which hides
 * it as a wall would.
 */
export function carriedLightCounts(
  own: boolean,
  bearer: RulePoint,
  viewers: readonly Viewer[],
  inside: InsideFn,
  invisible = false,
  dark?: DarkFn
): boolean {
  return own || (invisible ? viewers.filter((v) => perceivesInvisible(v, bearer)) : viewers).some((v) => inside(bearer, v.sight) && !fogHides(v, bearer, dark));
}
