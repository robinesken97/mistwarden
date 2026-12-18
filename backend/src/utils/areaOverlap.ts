// Added for Mistwarden on 2026-12-18.
/**
 * Whether two spell areas share any part of the map, as their outlines lie
 * (utils/areaGeometry.ts areaPath): for a spell that ends another where their
 * areas overlap (Daylight and Darkness, services/spellLight.ts).
 *
 * Every outline the map draws is convex: a circle, a cube's or a line's
 * rectangle, a cone's triangle, or a cone's quarter-circle sector (90°),
 * which is taken as a polygon along its arc. A circle meets a circle where
 * their centres are no further apart than their radii; a circle meets a
 * polygon where its centre is inside or an edge passes within its radius;
 * two polygons meet where no edge of either separates them. Touching counts.
 */

import { pointInArea, type AreaOutline } from './areaGeometry';

type Pt = { x: number; y: number };

/** Steps along a sector's arc when it is taken as a polygon. */
const ARC_STEPS = 16;
const EPS = 1e-6;

/** A circle stays a circle; a sector becomes its centre and points along its arc; a polygon is itself. */
function shapeOf(outline: AreaOutline): { circle: { centre: Pt; radius: number } } | { polygon: Pt[] } {
  if (outline.kind === 'circle') return { circle: { centre: outline.centre, radius: outline.radius } };
  if (outline.kind === 'polygon') return { polygon: outline.points };
  const { centre, radius, from, to } = outline;
  const arc = Array.from({ length: ARC_STEPS + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / ARC_STEPS;
    return { x: centre.x + Math.cos(a) * radius, y: centre.y + Math.sin(a) * radius };
  });
  return { polygon: [centre, ...arc] };
}

/** The shortest distance from `p` to the segment a–b. */
function segmentDistance(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function circleMeetsPolygon(c: { centre: Pt; radius: number }, points: Pt[]): boolean {
  if (pointInArea({ kind: 'polygon', points }, c.centre)) return true;
  return points.some((a, i) => segmentDistance(c.centre, a, points[(i + 1) % points.length]) <= c.radius + EPS);
}

/** Whether some edge of `a` has all of `b` on its far side (the separating axis test for convex polygons). */
function separatedByEdgeOf(a: Pt[], b: Pt[]): boolean {
  for (let i = 0; i < a.length; i++) {
    const p = a[i];
    const q = a[(i + 1) % a.length];
    const nx = q.y - p.y;
    const ny = p.x - q.x;
    if (nx === 0 && ny === 0) continue;
    const project = (v: Pt) => nx * v.x + ny * v.y;
    const aMin = Math.min(...a.map(project));
    const aMax = Math.max(...a.map(project));
    const bMin = Math.min(...b.map(project));
    const bMax = Math.max(...b.map(project));
    if (bMin > aMax + EPS || bMax < aMin - EPS) return true;
  }
  return false;
}

/** Whether two areas' outlines share any point. */
export function outlinesOverlap(first: AreaOutline, second: AreaOutline): boolean {
  const a = shapeOf(first);
  const b = shapeOf(second);
  if ('circle' in a && 'circle' in b) {
    return Math.hypot(a.circle.centre.x - b.circle.centre.x, a.circle.centre.y - b.circle.centre.y) <= a.circle.radius + b.circle.radius + EPS;
  }
  if ('circle' in a && 'polygon' in b) return circleMeetsPolygon(a.circle, b.polygon);
  if ('polygon' in a && 'circle' in b) return circleMeetsPolygon(b.circle, a.polygon);
  const pa = (a as { polygon: Pt[] }).polygon;
  const pb = (b as { polygon: Pt[] }).polygon;
  return !separatedByEdgeOf(pa, pb) && !separatedByEdgeOf(pb, pa);
}
