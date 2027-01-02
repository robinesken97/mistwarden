/**
 * Callbacks of MapCanvas that are made anew when only a part of the map
 * changes: its tokens, its walls and lights, its drawings, its areas.
 *
 * They are made out here because a callback made inside a component holds
 * everything its render holds. Two that are made anew at different times
 * hold each other's older renders, in a chain without an end, and with them
 * every scene shown before. Made here, each holds what it is given and no
 * more (MapCanvasKeeps.test.tsx counts it). One that follows the whole map
 * may stay inside: it is made anew with the scene, and the chain ends there.
 */

import type { RefObject } from 'react';
import type { CampaignMap, Position, Token } from '@/types';
import type { MapArea } from '@/types/areas';
import type { Drawing } from '@/types/drawings';
import type { LightSource, WallSegment } from '@/types/walls';
import { extractAssetId } from '@/utils/assetUrl';
import { drawingSentTo } from '@/utils/drawingRules';
import { isFreeArea, type FreeGround } from '@/utils/movementCost';
import { insidePolygon } from '@/utils/raycasting';
import { tokenCentre } from '@/utils/tokenCentre';
import { lightOfHidden, type pageSides } from '@/utils/tokenSides';
import { carriedLightCounts, isSeenToken, sensesOf, type InsideFn, type Lit, type Viewer } from '@/utils/visibilityRule';
import { areaDifficultCells, areaIsMagical, areaMovementCosts, type areaLights, type AreaFrame, type darknessOutlines, type fogAreas, type sightTest } from './aoeGeometry';
import { viewportFrame, type Viewport } from './layers';
import { tokensShownInPreview } from './previewSelection';
import type { createVisionCache } from './vision';

interface SightRuleArgs {
  visionCacheRef: RefObject<ReturnType<typeof createVisionCache>>;
  lightSources: LightSource[];
  spellLights: ReturnType<typeof areaLights>;
  wallSegments: WallSegment[];
  globalLightNow: boolean;
  isGM: boolean;
  tokens: Token[];
  sides: ReturnType<typeof pageSides>;
  previewedPlane: Parameters<typeof tokensShownInPreview>[4];
  darknessFn: ReturnType<typeof sightTest>;
  darkness: ReturnType<typeof darknessOutlines>;
  fog: ReturnType<typeof fogAreas>[number]['outline'][];
}

/** Whether the viewer owns the token `id` among these. */
export const ownsAmong = (tokens: readonly Token[], own: (token: Token) => boolean) => (id: string): boolean => tokens.some((t) => t.id === id && own(t));

/** Those of `drawings` that `role` is sent. */
export const drawingsSentTo = (drawings: readonly Drawing[], role: 'GM' | 'PLAYER') => (): Drawing[] => drawings.filter((d) => drawingSentTo(role, d));

/** The difficult squares and their costs without the kinds a feature frees a creature of. */
export const groundWithoutFor = (areaFrame: AreaFrame | null, all: readonly MapArea[]) => (free: FreeGround, strides: boolean) => {
  const areas = all.filter((a) => (!strides || areaIsMagical(a)) && !isFreeArea(free, { label: a.label, magical: areaIsMagical(a) }));
  return { cells: areaFrame ? areaDifficultCells(areas, areaFrame) : new Set<string>(), costs: areaFrame ? areaMovementCosts(areas, areaFrame) : new Map<string, number>() };
};

/** The other maps of `maps` whose day or night picture is the one at `address`. */
export const sharingPicture = (campaignMapList: readonly CampaignMap[] | undefined) => (mapId: string, address: string | null | undefined) => {
  const pictureId = extractAssetId(address);
  const fields = (m: Pick<CampaignMap, 'imageUrl' | 'nightImageUrl'>) =>
    (['imageUrl', 'nightImageUrl'] as const).filter((f) => extractAssetId(m[f]) === pictureId);
  return pictureId
    ? (campaignMapList ?? []).filter((m) => m.id !== mapId && fields(m).length > 0).map((m) => ({ ...m, fields: fields(m) }))
    : [];
};

/** The visibility rule's inputs for a set of viewer tokens (MapCanvas `ruleFor`). */
export const sightRule = ({ visionCacheRef, lightSources, spellLights, wallSegments, globalLightNow, isGM, tokens, sides, previewedPlane, darknessFn, darkness, fog }: SightRuleArgs) => {
  /** The last question and its answer: a page at rest asks the same at every redraw of the mist. */
  let last: { tokens: readonly Token[]; viewport: Viewport; seesAll: boolean; answer: ReturnType<typeof work> } | null = null;
  const sameGround = (a: Viewport, b: Viewport) => a.gridSize === b.gridSize && a.mapWidth === b.mapWidth && a.mapHeight === b.mapHeight && a.gridType === b.gridType && a.gridOffsetX === b.gridOffsetX && a.gridOffsetY === b.gridOffsetY
    && a.pictureWidth === b.pictureWidth && a.pictureHeight === b.pictureHeight;
  const work = (myTokens: readonly Token[], viewport: Viewport, held: ReadonlyMap<string, Position> | null = null, seesAll = false) => {
    const globalIllumination = globalLightNow;
    const inside: InsideFn = (p, poly) => poly.points.length >= 3 && insidePolygon(p, poly);
    // Lights tokens carry, at their centres. Like sight, a light moves when
    // its token is put down, unless `held` places it where a hand carries it
    // (the lighting layer's drag preview). A player holds only
    // the tokens the server sends; a GM preview holds every token, so only
    // those the previewed player could be sent bear a light (visible, on
    // their plane).
    const pool = isGM ? tokensShownInPreview(tokens, () => true, null, viewport, previewedPlane) : tokens;
    const bearers = pool.flatMap((t) => (t.light?.enabled === true
      ? [{ id: t.id, invisible: lightOfHidden(t, sides), light: { ...t.light, id: `carried:${t.id}`, ...tokenCentre({ size: t.size, position: held?.get(t.id) ?? t.position }, viewportFrame(viewport)) } }]
      : []));
    const carried: LightSource[] = bearers.map((b) => b.light);
    const mapLights = spellLights.length > 0 ? [...lightSources.filter((l) => l.enabled), ...spellLights] : lightSources.filter((l) => l.enabled);
    const candidates = carried.length > 0 ? [...mapLights, ...carried] : mapLights;
    const all = visionCacheRef.current.compute(myTokens, candidates, wallSegments, viewport, { globalIllumination });
    const viewers: Viewer[] = myTokens.map((t, i) => ({
      cx: all.tokenSight[i].cx,
      cy: all.tokenSight[i].cy,
      sight: all.tokenSight[i].poly,
      ...sensesOf(t, viewport.gridSize),
      selfPx: (Math.max(t.size.width, t.size.height) / 2) * viewport.gridSize,
    }));
    // A carried light shines for this viewer only while its bearer is theirs
    // or in their line of sight (carriedLightCounts): what the server counts.
    const mine = new Set(myTokens.map((t) => t.id));
    const keep = candidates.map((l, i) => seesAll || i < mapLights.length
      || carriedLightCounts(mine.has(bearers[i - mapLights.length].id), l, viewers, inside, bearers[i - mapLights.length].invisible, darknessFn));
    const enabledLights = carried.length > 0 ? candidates.filter((_, i) => keep[i]) : candidates;
    const vision = carried.length > 0 ? { ...all, lightVision: all.lightVision.filter((_, i) => keep[i]) } : all;
    const lits: Lit[] = enabledLights.map((l, i) => ({
      cx: l.x,
      cy: l.y,
      reach: vision.lightVision[i].poly,
      brightPx: l.brightRadius * viewport.gridSize,
      dimPx: l.dimRadius * viewport.gridSize,
    }));
    // Closed doors lie exactly on a sight polygon's boundary, so each viewer
    // tests the point nudged 2px toward itself, as the door filter always has.
    // `invisible`: the point is a creature invisibility hides (hiddenByInvisibility), seen only by the viewers that perceive it (isSeenToken).
    const canSee = (x: number, y: number, invisible = false) => viewers.some((v) => {
      const dx = v.cx - x;
      const dy = v.cy - y;
      const d = Math.hypot(dx, dy) || 1;
      return isSeenToken({ x: x + (dx / d) * 2, y: y + (dy / d) * 2 }, invisible, [v], lits, globalIllumination, inside, darknessFn);
    });
    return { vision, enabledLights, globalIllumination, canSee, darkness, fog };
  };
  return (myTokens: readonly Token[], viewport: Viewport, held: ReadonlyMap<string, Position> | null = null, seesAll = false) => {
    if (held === null && last && last.seesAll === seesAll && last.tokens.length === myTokens.length && last.tokens.every((t, n) => t === myTokens[n]) && sameGround(last.viewport, viewport)) return last.answer;
    const answer = work(myTokens, viewport, held, seesAll);
    if (held === null) last = { tokens: myTokens, viewport, seesAll, answer };
    return answer;
  };
};
