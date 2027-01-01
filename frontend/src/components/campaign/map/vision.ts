// ============================================
// Vision state — raycast visibility polygons for the dynamic lighting
// pipeline, computed separately from drawing so they can be memoized
// per source.
//
// Pure: no React, no component closures.
// ============================================

import type { Token } from '@/types';
import type { LightSource, WallSegment } from '@/types/walls';
import { computeVisibility, sameNumbers, wallsInReach, type VisibilityPolygon } from '@/utils/raycasting';
import { mapSizePx, viewportFrame, type Viewport } from './layers/types';
import { tokenCentre } from '@/utils/tokenCentre';
import { sightSquares } from '@/utils/visibilityRule';

/**
 * A visibility polygon plus its source center. The center is kept so
 * door line-of-sight checks can nudge the test point toward the viewer:
 * closed doors lie ON the polygon boundary, making a raw midpoint test
 * unreliable — shifting 2px inward places it safely inside the visible
 * area.
 */
export interface VisionSource {
  poly: VisibilityPolygon;
  cx: number;
  cy: number;
}

export interface VisionState {
  /**
   * One entry per viewer-controlled token: what it makes out unaided, bounded
   * by its darkvision radius. Empty (no points) for a token with none, and for
   * every token when Global Illumination is on, since then the sight polygon
   * alone decides.
   */
  tokenVision: VisionSource[];
  /**
   * One entry per viewer-controlled token with **no** radius limit — pure line
   * of sight, bounded only by walls.
   *
   * This is what a light is allowed to reveal. A sight radius says how far you
   * can make something out in the dark; it does not stop you seeing a lit room
   * across a courtyard. Keeping the two separate is what stops a light behind a
   * wall lighting that room for someone who cannot see into it.
   */
  tokenSight: VisionSource[];
  /** One entry per enabled light source (dim radius applied). */
  lightVision: VisionSource[];
}

export interface VisionOptions {
  /** Everything in line of sight counts as lit, so no darkvision raycast is needed. */
  globalIllumination?: boolean;
}

const NO_REACH: VisibilityPolygon = { points: [] };

/**
 * Token center (canvas px) + sight radius (px) for a viewer token. The centre
 * is the one the server judges sight from, so what is sent and what is drawn
 * start from the same point.
 */
function tokenSource(token: Token, viewport: Viewport): { cx: number; cy: number; r: number } {
  const { x, y } = tokenCentre(token, viewportFrame(viewport));
  return { cx: x, cy: y, r: sightSquares(token) * viewport.gridSize };
}

/**
 * The tokens a viewer looks through: their own, less any whose vision the GM
 * turned off (a familiar, a mount, someone unconscious), which are still
 * theirs and still drawn, their own square lit like any of theirs. The
 * server leaves out the same (playerSightOnLitMap).
 */
export function sightTokens(tokens: readonly Token[], own: (t: Token) => boolean): Token[] {
  return tokens.filter((t) => own(t) && t.visionEnabled !== false);
}

/**
 * Compute visibility polygons for the viewer's tokens and all enabled
 * lights. Order matches the legacy render pipeline: tokens first, then
 * lights.
 */
export function computeVisionState(
  myTokens: readonly Token[],
  enabledLights: readonly LightSource[],
  wallSegments: readonly WallSegment[],
  viewport: Viewport,
  options: VisionOptions = {}
): VisionState {
  const { w: mapWidthPx, h: mapHeightPx } = mapSizePx(viewport);
  const globalIllumination = options.globalIllumination ?? false;

  // Line of sight is always computed; it is what every other test is clipped to.
  const tokenSight: VisionSource[] = myTokens.map((token) => {
    const { cx, cy } = tokenSource(token, viewport);
    const poly = computeVisibility({ x: cx, y: cy }, wallSegments as WallSegment[], mapWidthPx, mapHeightPx, 0);
    return { poly, cx, cy };
  });

  // Darkvision reach: a second, bounded raycast, only for a token that has any
  // and only when it matters.
  const tokenVision: VisionSource[] = myTokens.map((token) => {
    const { cx, cy, r } = tokenSource(token, viewport);
    if (globalIllumination || r <= 0) return { poly: NO_REACH, cx, cy };
    const poly = computeVisibility({ x: cx, y: cy }, wallSegments as WallSegment[], mapWidthPx, mapHeightPx, r);
    return { poly, cx, cy };
  });

  const lightVision: VisionSource[] = enabledLights.map((light) => {
    const dimRadiusPx = light.dimRadius * viewport.gridSize;
    const poly = computeVisibility({ x: light.x, y: light.y }, wallSegments as WallSegment[], mapWidthPx, mapHeightPx, dimRadiusPx);
    return { poly, cx: light.x, cy: light.y };
  });

  return { tokenVision, tokenSight, lightVision };
}

/**
 * The sight of the GM's lighting preview (map/gmView.ts), which looks
 * through no token: the whole map, so only the lights decide what is dark.
 */
export function wholeMapSight(mapWidthPx: number, mapHeightPx: number): VisionSource {
  return {
    poly: { points: [{ x: 0, y: 0 }, { x: mapWidthPx, y: 0 }, { x: mapWidthPx, y: mapHeightPx }, { x: 0, y: mapHeightPx }] },
    cx: mapWidthPx / 2,
    cy: mapHeightPx / 2,
  };
}

/**
 * Memoized visibility computation. Raycasting a source
 * against every wall is the dominant per-frame cost on lit maps, so
 * cache each source's polygon and recompute ONLY when that source's
 * position/radius changes or the wall set changes.
 *
 * Wall-set identity is the invalidation key: `useWallHistory` hands back
 * a stable array reference until a wall mutation, so a plain reference
 * check tells when geometry changes. Then lines of sight are worked out
 * again (one that comes out the same stays the same object), and a light or a darkvision only where the walls within its own
 * radius changed: a door opened at one end of a castle leaves the lights at
 * the other as they are, and the lighting composite with them. During a
 * token drag only the moved viewer token misses; all other tokens and
 * every light stay cached.
 *
 * Instantiate ONE cache per MapCanvas (a ref) — never share across maps.
 */
export interface VisionCache {
  compute(
    myTokens: readonly Token[],
    enabledLights: readonly LightSource[],
    wallSegments: readonly WallSegment[],
    viewport: Viewport,
    options?: VisionOptions
  ): VisionState;
}

interface CachedSource {
  x: number;
  y: number;
  r: number;
  src: VisionSource;
  /** The walls it was worked out or last checked against, and those within its radius; absent without one. */
  walls?: readonly WallSegment[];
  near?: Float64Array;
}

const samePoints = (a: VisibilityPolygon, b: VisibilityPolygon): boolean =>
  a.points.length === b.points.length && a.points.every((p, i) => p.x === b.points[i].x && p.y === b.points[i].y);

export function createVisionCache(): VisionCache {
  let lastSize = '';
  const tokenCache = new Map<string, CachedSource>();
  const sightCache = new Map<string, CachedSource>();
  const lightCache = new Map<string, CachedSource>();

  /** What is seen from a place as far as `r` above 0: from `cache` while the place, the radius and the walls within it stay the same. */
  const withinRadius = (cache: Map<string, CachedSource>, id: string, x: number, y: number, r: number, walls: readonly WallSegment[], w: number, h: number): VisionSource => {
    const hit = cache.get(id);
    const same = hit !== undefined && hit.x === x && hit.y === y && hit.r === r;
    if (same && hit.walls === walls) return hit.src;
    const near = wallsInReach({ x, y }, walls, w, h, r);
    if (same && hit.near && sameNumbers(near, hit.near)) {
      hit.walls = walls;
      return hit.src;
    }
    const src: VisionSource = { poly: computeVisibility({ x, y }, walls as WallSegment[], w, h, r), cx: x, cy: y };
    cache.set(id, { x, y, r, src, walls, near });
    return src;
  };

  return {
    compute(myTokens, enabledLights, wallSegments, viewport, options = {}) {
      const { w: mapWidthPx, h: mapHeightPx } = mapSizePx(viewport);
      const globalIllumination = options.globalIllumination ?? false;

      // Another map, or this one made larger: its edges bound every look.
      const size = `${mapWidthPx}x${mapHeightPx}`;
      if (size !== lastSize) {
        tokenCache.clear();
        sightCache.clear();
        lightCache.clear();
        lastSize = size;
      }

      const seenTokens = new Set<string>();

      // Line of sight, keyed by position only — see VisionState.tokenSight.
      const tokenSight: VisionSource[] = myTokens.map((token) => {
        const { cx, cy } = tokenSource(token, viewport);
        seenTokens.add(token.id);
        const hit = sightCache.get(token.id);
        const same = hit !== undefined && hit.x === cx && hit.y === cy;
        if (same && hit.walls === wallSegments) return hit.src;
        const poly = computeVisibility({ x: cx, y: cy }, wallSegments as WallSegment[], mapWidthPx, mapHeightPx, 0);
        // A wall out of its sight changed: the same polygon is the same object, by which the lighting composite knows it is still good.
        const src: VisionSource = same && samePoints(poly, hit.src.poly) ? hit.src : { poly, cx, cy };
        sightCache.set(token.id, { x: cx, y: cy, r: 0, src, walls: wallSegments });
        return src;
      });
      for (const id of sightCache.keys()) if (!seenTokens.has(id)) sightCache.delete(id);

      // Darkvision reach, keyed by position and radius. A change of radius
      // misses this entry only; Global Illumination folds every radius to 0,
      // so toggling it recomputes each darkvision entry once and nothing else.
      const tokenVision: VisionSource[] = myTokens.map((token) => {
        const { cx, cy, r: real } = tokenSource(token, viewport);
        const r = globalIllumination ? 0 : real;
        if (r > 0) return withinRadius(tokenCache, token.id, cx, cy, r, wallSegments, mapWidthPx, mapHeightPx);
        const hit = tokenCache.get(token.id);
        if (hit && hit.x === cx && hit.y === cy && hit.r === r) return hit.src;
        const src: VisionSource = { poly: NO_REACH, cx, cy };
        tokenCache.set(token.id, { x: cx, y: cy, r, src });
        return src;
      });
      for (const id of tokenCache.keys()) if (!seenTokens.has(id)) tokenCache.delete(id);

      const seenLights = new Set<string>();
      const lightVision: VisionSource[] = enabledLights.map((light) => {
        const r = light.dimRadius * viewport.gridSize;
        seenLights.add(light.id);
        if (r > 0) return withinRadius(lightCache, light.id, light.x, light.y, r, wallSegments, mapWidthPx, mapHeightPx);
        // No radius at all is no bound (computeVisibility): any wall counts.
        const hit = lightCache.get(light.id);
        if (hit && hit.x === light.x && hit.y === light.y && hit.r === r && hit.walls === wallSegments) return hit.src;
        const src: VisionSource = { poly: computeVisibility({ x: light.x, y: light.y }, wallSegments as WallSegment[], mapWidthPx, mapHeightPx, r), cx: light.x, cy: light.y };
        lightCache.set(light.id, { x: light.x, y: light.y, r, src, walls: wallSegments });
        return src;
      });
      for (const id of lightCache.keys()) if (!seenLights.has(id)) lightCache.delete(id);

      return { tokenVision, tokenSight, lightVision };
    },
  };
}
