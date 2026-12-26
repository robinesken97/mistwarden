// Added for Mistwarden on 2026-12-26.
/**
 * What a player's darkness and remembered ground look like, for the pixel
 * tests in e2e/lighting.spec.ts, which run this file in a real browser: the
 * lighting layer draws with canvas operations no test canvas has.
 *
 * Each scene has a viewer who looks from one place and then walks away. It is
 * drawn by the app's own code, over plain white ground.
 */

import type { Token } from '@/types';
import type { LightSource, WallSegment } from '@/types/walls';
import { computeVisionState } from '@/components/campaign/map/vision';
import { drawDynamicLighting, type LightingDrawState } from '@/components/campaign/map/layers/drawLights';
import type { Viewport } from '@/components/campaign/map/layers/types';
import { exploredPartsFromCoverage, memoryPicture, type MemoryPicture } from '@/components/campaign/map/exploration';
import { addParts, emptyParts, hasPart, partRaster } from '@/utils/exploredParts';
import { sightTest, type AreaOutline } from '@/utils/areaGeometry';
import { isPointVisible } from '@/utils/raycasting';
import { isSeen, sensesOf, type Lit, type SenseFields, type Viewer } from '@/utils/visibilityRule';

const GRID = 50;
const MAP = { width: 32, height: 16 };
const W = MAP.width * GRID;
const H = MAP.height * GRID;

interface Scene {
  /** Where the viewer looks from, in map pixels, one after the other. */
  from: Array<{ x: number; y: number }>;
  /** The torch the viewer carries: its radii in squares. */
  torch?: { bright: number; dim: number };
  senses?: SenseFields;
  walls?: Array<[number, number, number, number]>;
  darkness?: AreaOutline[];
  fog?: AreaOutline[];
  globalIllumination?: boolean;
}

const A = { x: 425, y: 425 };
const CIRCLE: AreaOutline = { kind: 'circle', centre: { x: 625, y: 375 }, radius: 110 };
/** A wall from the map's top to its bottom at x 625, in the middle of its squares, with an open door in it. */
const DOOR: Scene['walls'] = [[625, 0, 625, 375], [625, 475, 625, H]];

export const SCENES = {
  torch: { from: [A], torch: { bright: 3, dim: 6 } },
  darkvision: { from: [A], senses: { sightRadius: 5 } },
  blindsight: { from: [A], senses: { blindsightRadius: 5 }, walls: [[525, 0, 525, H]] },
  door: { from: [{ x: 475, y: 325 }], torch: { bright: 6, dim: 9 }, walls: DOOR },
  bothSides: { from: [{ x: 475, y: 275 }, { x: 475, y: 575 }], torch: { bright: 6, dim: 9 }, walls: DOOR },
  corner: { from: [A], torch: { bright: 4, dim: 7 }, walls: [[525, 325, 525, 525], [525, 325, 800, 325], [525, 525, 800, 525]] },
  /** A wall across the parts, not along them. */
  slanted: { from: [A], torch: { bright: 4, dim: 7 }, walls: [[520, 200, 570, 700]] },
  darkness: { from: [A], torch: { bright: 4, dim: 7 }, darkness: [CIRCLE] },
  fog: { from: [A], torch: { bright: 4, dim: 7 }, fog: [CIRCLE] },
  daylight: { from: [A], globalIllumination: true, walls: [[525, 325, 525, 525], [225, 125, 325, 175]] },
} satisfies Record<string, Scene>;
export type SceneName = keyof typeof SCENES;

/** Where the viewer walks to: out of reach of what it saw. */
const AWAY = { x: 1475, y: 725 };

function canvas(width: number, height: number): HTMLCanvasElement {
  return Object.assign(document.createElement('canvas'), { width, height });
}
const shownAt = (c: HTMLCanvasElement, at: { x: number; y: number }) => c.getContext('2d')!.getImageData(at.x, at.y, 1, 1).data[1];
const pixelsOf = (c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;

function stage(name: SceneName) {
  const scene: Scene = SCENES[name];
  const viewport: Viewport = { zoom: 1, panOffset: { x: 0, y: 0 }, gridSize: GRID, mapWidth: MAP.width, mapHeight: MAP.height };
  const walls: WallSegment[] = (scene.walls ?? []).map(([x1, y1, x2, y2], i) => ({ id: `w${i}`, x1, y1, x2, y2, type: 'wall' }));
  const holders = {
    lightingCanvas: { current: null as HTMLCanvasElement | null }, coverageCanvas: { current: null as HTMLCanvasElement | null }, lightCanvas: { current: null },
    edgeCanvas: { current: null },
    blurCanvas: { current: null },
    memoryCanvas: { current: null },
  };
  const compositeCache: LightingDrawState['compositeCache'] = { current: null };
  const ground = canvas(W, H);
  const g = ground.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, H);

  /** The scene from `at`: what is shown, and what the shared visibility rule says of a point. */
  const look = (at: { x: number; y: number }, explored: MemoryPicture | null, gmPreview = false) => {
    const token = {
      id: 'viewer', position: { x: (at.x - GRID / 2) / GRID, y: MAP.height - (at.y + GRID / 2) / GRID }, size: { width: 1, height: 1 }, sightRadius: 0, ...scene.senses,
    } as unknown as Token;
    const lights: LightSource[] = scene.torch
      ? [{ id: 'torch', ...at, brightRadius: scene.torch.bright, dimRadius: scene.torch.dim, color: '#ff8800', enabled: true }]
      : [];
    const vision = computeVisionState([token], lights, walls, viewport, { globalIllumination: scene.globalIllumination });
    const shown = canvas(W, H);
    const ctx = shown.getContext('2d')!;
    ctx.drawImage(ground, 0, 0);
    drawDynamicLighting(ctx, {
      ...holders, ...vision, myTokens: [token], enabledLights: lights, globalIllumination: scene.globalIllumination ?? false,
      darkness: scene.darkness, fog: scene.fog, explored, walls, terrainCanvas: ground, dpr: 1, compositeCache, gmPreview,
    }, viewport);
    const viewer: Viewer = { cx: at.x, cy: at.y, sight: vision.tokenSight[0].poly, selfPx: GRID / 2, ...sensesOf(token, GRID) };
    const lits: Lit[] = lights.map((l, i) => ({ cx: l.x, cy: l.y, reach: vision.lightVision[i].poly, brightPx: l.brightRadius * GRID, dimPx: l.dimRadius * GRID }));
    const dark = sightTest(scene.darkness ?? [], (scene.fog ?? []).map((outline) => ({ outline })));
    const sees = (x: number, y: number) =>
      isSeen({ x, y }, [viewer], lits, scene.globalIllumination ?? false, (p, poly) => poly.points.length >= 3 && isPointVisible(p, poly), dark);
    return { shown, coverage: holders.coverageCanvas.current!, darkness: holders.lightingCanvas.current!, sees };
  };
  return { scene, walls, look };
}

/** The nearest wall to a point: how far off it is, how far along it from its nearer end, and the point mirrored in it. */
function nearestWall(walls: readonly WallSegment[], x: number, y: number) {
  let nearest = { off: Infinity, along: 0, mirror: [x, y] as const };
  for (const { x1, y1, x2, y2 } of walls) {
    const length = Math.hypot(x2 - x1, y2 - y1);
    const [ux, uy] = [(x2 - x1) / length, (y2 - y1) / length];
    const along = (x - x1) * ux + (y - y1) * uy;
    const off = (x - x1) * -uy + (y - y1) * ux;
    if (along < 0 || along > length || Math.abs(off) >= nearest.off) continue;
    nearest = { off: Math.abs(off), along: Math.min(along, length - along), mirror: [x + 2 * off * uy, y - 2 * off * ux] };
  }
  return nearest;
}

/** The darkness laid over the map against the hard-edged one, the coverage taken from full dark. */
export function edge(name: SceneName, gmPreview: boolean) {
  const { scene, walls, look } = stage(name);
  const at = scene.from[0];
  const { shown, coverage, darkness } = look(at, null, gmPreview);
  const [seen, dark, screen] = [pixelsOf(coverage), pixelsOf(darkness), pixelsOf(shown)];
  /** Pixels lighter than with the hard edge, pixels the softness makes darker, and those of them right at the middle of a wall that sight ends at. */
  let lighter = 0;
  let softened = 0;
  let softenedAtWall = 0;
  /** Pixels in full darkness that a light's glow shows on; the glow around the viewer's own token lies over the darkness. */
  let glowing = 0;
  /** Pixels the softness makes darker than any ground around them is with the hard edge: x, y, hard, soft, the darkest around. */
  const overdark: number[][] = [];
  for (let i = 0; i < W * H; i++) {
    if (!gmPreview && dark[i * 4 + 3] > 250 && screen[i * 4 + 1] > 20 && Math.hypot((i % W) - at.x, Math.floor(i / W) - at.y) > 2 * GRID) glowing += 1;
    const added = dark[i * 4 + 3] - (255 - seen[i * 4 + 3]);
    // Two sums rounded apart.
    if (added < -1) lighter += 1;
    if (added < 25) continue;
    softened += 1;
    let darkest = 0;
    for (let dy = -10; dy <= 10; dy++) for (let dx = -10; dx <= 10; dx++) darkest = Math.max(darkest, 255 - (seen[(i + dy * W + dx) * 4 + 3] ?? 255));
    if (dark[i * 4 + 3] > darkest + 3) overdark.push([i % W, Math.floor(i / W), 255 - seen[i * 4 + 3], dark[i * 4 + 3], darkest]);
    const wall = nearestWall(walls, (i % W) + 0.5, Math.floor(i / W) + 0.5);
    if (wall.off >= 3 || wall.along <= GRID / 2) continue;
    // Blindsight goes on behind the wall: its circle's own edge is soft there too.
    const [mx, my] = wall.mirror.map(Math.floor);
    if (seen[(my * W + mx) * 4 + 3] === 0) softenedAtWall += 1;
  }
  return { lighter, softened, softenedAtWall, glowing, overdark: overdark.map(String) };
}

/** The scene looked at from every place it names, and then from AWAY with what was seen remembered. */
export function walk(name: SceneName) {
  const { scene, walls, look } = stage(name);
  const raster = partRaster(MAP);
  const partPx = W / raster.cols;
  const memory = emptyParts(raster);
  const rules: Array<(x: number, y: number) => boolean> = [];
  let seen!: HTMLCanvasElement;
  for (const at of scene.from) {
    const { shown, coverage, sees } = look(at, null);
    seen = shown;
    rules.push(sees);
    addParts(memory, exploredPartsFromCoverage(coverage, raster, { current: null })!);
  }
  const sees = (x: number, y: number) => rules.some((rule) => rule(x, y));
  // A part is decided at its middle. One whose middle lies within 2 px of the edge of what is seen may go either way.
  const wrong: number[] = [];
  let remembered = 0;
  for (let i = 0; i < raster.cols * raster.rows; i++) {
    const x = ((i % raster.cols) + 0.5) * partPx;
    const y = (Math.floor(i / raster.cols) + 0.5) * partPx;
    const seen = sees(x, y);
    if (hasPart(memory, i)) remembered += 1;
    if (hasPart(memory, i) === seen) continue;
    if ([[2, 0], [-2, 0], [0, 2], [0, -2]].every(([dx, dy]) => sees(x + dx, y + dy) === seen)) wrong.push(i);
  }

  const after = look(AWAY, memoryPicture({ ...raster, parts: memory }, walls, { w: W, h: H }));
  const shown = pixelsOf(after.shown);
  /** Shown pixels that lie further than a part from anything seen, then or now. */
  let leaked = 0;
  /** Shown pixels behind a wall whose near side alone was seen. */
  let behindWall = 0;
  /** Remembered ground neither dark nor at its full: the soft edge. */
  const full = shownAt(after.shown, scene.from[0]);
  let soft = 0;
  let grey = 0;
  for (let y = 0; y < H; y += 2) {
    for (let x = 0; x < W; x += 2) {
      const light = shown[(y * W + x) * 4 + 1];
      if (light <= 14 || after.sees(x, y)) continue;
      grey += 1;
      if (light < full - 10) soft += 1;
      const wall = nearestWall(walls, x + 0.5, y + 0.5);
      if (wall.off > 1 && wall.off < partPx && wall.along > 2 * partPx && !sees(x, y) && sees(...wall.mirror)) behindWall += 1;
      if (![0, 1, -1].some((dx) => [0, 1, -1].some((dy) => sees(x + dx * partPx, y + dy * partPx) || after.sees(x + dx * partPx, y + dy * partPx)))) leaked += 1;
    }
  }
  return { remembered, wrong, grey, soft, leaked, behindWall, seen, picture: after.shown };
}
