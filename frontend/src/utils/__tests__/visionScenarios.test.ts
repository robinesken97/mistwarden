/**
 * The shared vision scenarios, run against the rule the client draws by.
 *
 * The same file runs in the backend suite against the server's token filter.
 * Here each sample point is checked for its tier, and every token is checked
 * to be seen exactly when the server would send it.
 */

import { describe, it, expect } from 'vitest';
import fixture from '../__fixtures__/vision-scenarios.json';
import { computeVisibility, isPointVisible } from '../raycasting';
import { tierAt, isSeenToken, carriedLightCounts, sensesOf, type Viewer, type Lit, type InsideFn } from '../visibilityRule';
import { tokenCentre, type GridFrame } from '../tokenCentre';
import { hiddenByInvisibility } from '../tokenMask';
import type { Side } from '../rules/effects/aura';
import type { CarriedLight, WallSegment } from '@/types/walls';
import { areaLights, areaSightTest, type AreaFrame, type AreaSpec } from '../areaGeometry';

const { width, height, gridSize } = fixture.map;
const mapW = width * gridSize;
const mapH = height * gridSize;
type ScenarioArea = AreaSpec & { id: string; effect: string; audience: string; kind: string };
type Scenario = (typeof fixture.scenarios)[number] & { grid?: Partial<GridFrame>; areas?: ScenarioArea[]; sides?: Record<string, string> };
const inside: InsideFn = (p, poly) => poly.points.length >= 3 && isPointVisible(p, poly);

type ScenarioToken = (typeof fixture.scenarios)[number]['tokens'][number] & {
  controlledBy?: string; sightRadius?: number; blindsightRadius?: number; truesightRadius?: number; seesInvisible?: boolean; conditions?: string[]; disposition?: string; type?: string; size?: { width: number; height: number }; visible?: boolean; light?: CarriedLight;
};

// Token grid coordinates count y from the bottom row; pixels count from the top.
// The centre is the server's, from the file both packages share.
const centre = (t: ScenarioToken, s: Scenario) => {
  const w = t.size?.width ?? 1;
  const h = t.size?.height ?? 1;
  const frame: GridFrame = { ...fixture.map, ...s.grid };
  return { ...tokenCentre({ position: { x: t.x, y: t.y }, size: { width: w, height: h } }, frame), w, h };
};

describe('vision scenarios (client: tiers and what is seen)', () => {
  it.each((fixture.scenarios as Scenario[]).map((s) => [s.name, s] as const))('%s', (_name, s) => {
    const walls = s.walls as WallSegment[];
    // What the page knows of their sides besides the tokens (tokenSides.ts).
    const sides = new Map(Object.entries(s.sides ?? {}) as Array<[string, Side]>);
    // What the browser holds: the server never sends a player a hidden token.
    const held = (s.tokens as ScenarioToken[]).filter((t) => t.visible !== false);
    const mine = held.filter((t) => t.controlledBy === fixture.viewer);
    const viewers: Viewer[] = mine.map((t) => {
      const c = centre(t, s);
      return {
        cx: c.x, cy: c.y,
        sight: computeVisibility({ x: c.x, y: c.y }, walls, mapW, mapH, 0),
        ...sensesOf(t, gridSize),
        selfPx: (Math.max(c.w, c.h) / 2) * gridSize,
      };
    });
    const lits: Lit[] = s.lights.map((l) => ({
      cx: l.x, cy: l.y,
      reach: computeVisibility({ x: l.x, y: l.y }, walls, mapW, mapH, l.dimRadius * gridSize),
      brightPx: l.brightRadius * gridSize,
      dimPx: l.dimRadius * gridSize,
    }));
    // The spell areas: their magical darkness and fog, and the lights they shed as map lights.
    const frame: AreaFrame = { ...fixture.map, ...s.grid, feetPerSquare: 5, coneRule: 'width-equals-distance' };
    const dark = areaSightTest(s.areas ?? [], frame);
    for (const l of areaLights(s.areas ?? [], frame)) {
      lits.push({
        cx: l.x, cy: l.y,
        reach: computeVisibility({ x: l.x, y: l.y }, walls, mapW, mapH, l.dimRadius * gridSize),
        brightPx: l.brightRadius * gridSize,
        dimPx: l.dimRadius * gridSize,
      });
    }
    // The lights the held tokens carry, as MapCanvas counts them.
    for (const t of held) {
      if (t.light?.enabled !== true) continue;
      const c = centre(t, s);
      if (!carriedLightCounts(t.controlledBy === fixture.viewer, c, viewers, inside, hiddenByInvisibility(t, sides), dark)) continue;
      lits.push({
        cx: c.x, cy: c.y,
        reach: computeVisibility({ x: c.x, y: c.y }, walls, mapW, mapH, t.light.dimRadius * gridSize),
        brightPx: t.light.brightRadius * gridSize,
        dimPx: t.light.dimRadius * gridSize,
      });
    }

    for (const sample of s.samples) {
      expect({ ...sample, got: tierAt({ x: sample.x, y: sample.y }, viewers, lits, s.globalIllumination, inside, dark) })
        .toEqual({ ...sample, got: sample.tier });
    }
    for (const t of s.tokens as ScenarioToken[]) {
      const c = centre(t, s);
      const seen = t.visible !== false && (t.controlledBy === fixture.viewer || isSeenToken({ x: c.x, y: c.y }, hiddenByInvisibility(t, sides), viewers, lits, s.globalIllumination, inside, dark));
      expect({ token: t.id, seen }).toEqual({ token: t.id, seen: s.expectVisible.includes(t.id) });
    }
  });
});
