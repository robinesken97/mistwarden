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
import { computeVisionState, createVisionCache, sightTokens } from '@/components/campaign/map/vision';
import { drawDynamicLighting, type LightingDrawState } from '@/components/campaign/map/layers/drawLights';
import type { Viewport } from '@/components/campaign/map/layers/types';
import { LOOK_EVERY_MS } from '@/components/campaign/map/canvasMark';
import { createMemoryPainter, exploredPartsFromCoverage, type MemoryPicture } from '@/components/campaign/map/exploration';
import { addParts, addRuns, emptyParts, hasPart, partRaster } from '@/utils/exploredParts';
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
  /** A second token beside the viewer, without vision but with blindsight, listed before or after it. */
  companion?: 'first' | 'last';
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
  /** Who does not see lends its senses to nobody: no disc through the wall, wherever it is listed. */
  companionFirst: { from: [A], torch: { bright: 4, dim: 7 }, walls: [[525, 0, 525, H]], companion: 'first' },
  companionLast: { from: [A], torch: { bright: 4, dim: 7 }, walls: [[525, 0, 525, H]], companion: 'last' },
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
    wideCanvas: { current: null },
    greyCanvas: { current: null },
  };
  const compositeCache: LightingDrawState['compositeCache'] = { current: null };
  const ground = canvas(W, H);
  const g = ground.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, W, H);

  const paintGround: LightingDrawState['ground'] = (ctx) => ctx.drawImage(ground, 0, 0);

  /** The scene from `at`: what is shown, and what the shared visibility rule says of a point. */
  const look = (at: { x: number; y: number }, explored: MemoryPicture | null, gmPreview = false) => {
    const tokenAt = (id: string, x: number, y: number, more?: object) => ({
      id, position: { x: (x - GRID / 2) / GRID, y: MAP.height - (y + GRID / 2) / GRID }, size: { width: 1, height: 1 }, sightRadius: 0, ...more,
    } as unknown as Token);
    const token = tokenAt('viewer', at.x, at.y, scene.senses);
    const beside = { x: at.x, y: at.y - GRID };
    const companion = tokenAt('companion', beside.x, beside.y, { visionEnabled: false, blindsightRadius: 5 });
    const tokens = !scene.companion ? [token] : scene.companion === 'first' ? [companion, token] : [token, companion];
    const lights: LightSource[] = scene.torch
      ? [{ id: 'torch', ...at, brightRadius: scene.torch.bright, dimRadius: scene.torch.dim, color: '#ff8800', enabled: true }]
      : [];
    const vision = computeVisionState(sightTokens(tokens, () => true), lights, walls, viewport, { globalIllumination: scene.globalIllumination });
    /** The same sight, with the view shifted. */
    const panned = (x: number) => {
      const shown = canvas(W, H);
      const ctx = shown.getContext('2d')!;
      ctx.translate(x, 0);
      ctx.drawImage(ground, 0, 0);
      drawDynamicLighting(ctx, {
        ...holders, ...vision, myTokens: tokens, enabledLights: lights, globalIllumination: scene.globalIllumination ?? false,
        darkness: scene.darkness, fog: scene.fog, explored, ground: paintGround, compositeCache, gmPreview,
      }, { ...viewport, panOffset: { x, y: 0 } });
      return shown;
    };
    const shown = panned(0);
    const viewers: Viewer[] = [{ cx: at.x, cy: at.y, sight: vision.tokenSight[0].poly, selfPx: GRID / 2, ...sensesOf(token, GRID) }];
    // It knows its own square and no more.
    if (scene.companion) viewers.push({ cx: beside.x, cy: beside.y, sight: { points: [] }, selfPx: GRID / 2, darkvisionPx: 0 });
    const lits: Lit[] = lights.map((l, i) => ({ cx: l.x, cy: l.y, reach: vision.lightVision[i].poly, brightPx: l.brightRadius * GRID, dimPx: l.dimRadius * GRID }));
    const dark = sightTest(scene.darkness ?? [], (scene.fog ?? []).map((outline) => ({ outline })));
    const sees = (x: number, y: number) =>
      isSeen({ x, y }, viewers, lits, scene.globalIllumination ?? false, (p, poly) => poly.points.length >= 3 && isPointVisible(p, poly), dark);
    return { shown, coverage: holders.coverageCanvas.current!, darkness: holders.lightingCanvas.current!, sees, panned };
  };
  return { scene, walls, look };
}

/** The nearest wall to a point: how far off it is, how far along it from its nearer end, the point mirrored in it, and the way it runs. */
function nearestWall(walls: readonly WallSegment[], x: number, y: number) {
  let nearest = { off: Infinity, along: 0, mirror: [x, y] as const, run: [0, 0] };
  for (const { x1, y1, x2, y2 } of walls) {
    const length = Math.hypot(x2 - x1, y2 - y1);
    const [ux, uy] = [(x2 - x1) / length, (y2 - y1) / length];
    const along = (x - x1) * ux + (y - y1) * uy;
    const off = (x - x1) * -uy + (y - y1) * ux;
    if (along < 0 || along > length || Math.abs(off) >= nearest.off) continue;
    nearest = { off: Math.abs(off), along: Math.min(along, length - along), mirror: [x + 2 * off * uy, y - 2 * off * ux], run: [ux, uy] };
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
    // Where a shape's own edge runs into the wall it is soft up to there.
    const along = [-10, 10].map((d) => seen[((Math.floor(i / W) + Math.round(d * wall.run[1])) * W + (i % W) + Math.round(d * wall.run[0])) * 4 + 3]);
    if (along.every((alpha) => Math.abs(alpha - seen[i * 4 + 3]) < 8)) softenedAtWall += 1;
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

  const after = look(AWAY, createMemoryPainter()({ ...raster, parts: memory }, walls, { w: W, h: H }));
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

/** Two remembered squares, the browser empties their canvas, a third is seen: the remembered pixels that show from AWAY at each of the three. */
export function emptied(): number[] {
  const raster = partRaster(MAP);
  const paint = createMemoryPainter();
  const walls: WallSegment[] = [];
  let parts = emptyParts(raster);
  const remember = (x: number, y: number) => {
    parts = parts.slice();
    for (let row = y; row < y + 24; row++) addRuns(parts, [row * raster.cols + x, 24], raster.cols * raster.rows);
    return paint({ ...raster, parts }, walls, { w: W, h: H })!;
  };
  const showing = (picture: MemoryPicture) => {
    const { shown, sees } = stage('darkvision').look(AWAY, picture);
    const data = pixelsOf(shown);
    let count = 0;
    for (let i = 0; i < W * H; i++) if (data[i * 4 + 1] > 14 && !sees(i % W, Math.floor(i / W))) count += 1;
    return count;
  };
  remember(8, 8);
  const both = remember(60, 60);
  const counts = [showing(both)];
  both.corners.getContext('2d')!.clearRect(0, 0, raster.cols + 1, raster.rows + 1);
  counts.push(showing(both), showing(remember(120, 8)));
  return counts;
}

/** The browser empties the darkness itself while the map rests, then the view moves: ground shown lit where the viewer sees nothing. */
export async function darknessEmptied(): Promise<{ before: number; emptied: number; after: number }> {
  const { darkness, sees, panned } = stage('torch').look(A, null);
  const PAN = 40;
  const lit = (shown: HTMLCanvasElement) => {
    const data = pixelsOf(shown);
    let count = 0;
    for (let y = 0; y < H; y += 2) for (let x = 0; x < W - PAN; x += 2) if (data[(y * W + x + PAN) * 4 + 1] > 14 && !sees(x, y)) count += 1;
    return count;
  };
  const before = lit(panned(PAN));
  darkness.getContext('2d')!.clearRect(0, 0, W, H);
  // What the look prevents, seen while the last one is still trusted.
  const emptied = lit(panned(PAN));
  await new Promise((resolve) => { setTimeout(resolve, LOOK_EVERY_MS); });
  return { before, emptied, after: lit(panned(PAN)) };
}

/** Where a shape's own edge meets a wall: a point of the edge per pixel along it, and the way into what is seen. */
const JOINS: Partial<Record<SceneName, () => Array<Array<{ x: number; y: number; into: readonly [number, number] }>>>> = {
  // The circle of 5 squares, where it crosses the wall at x 525.
  blindsight: () => [1, -1].map((side) => Array.from({ length: 60 }, (_, i) => {
    const angle = side * (Math.acos(100 / 250) + (i - 30) / 250);
    const [ux, uy] = [Math.cos(angle), Math.sin(angle)];
    return { x: A.x + 250 * ux, y: A.y + 250 * uy, into: [-ux, -uy] as const };
  })),
  // The shadow's edge from a wall's end.
  corner: () => [shadowEdge(A, 525, 325, [1, 1]), shadowEdge(A, 525, 525, [1, -1])].map((edge) => edge.map(({ into, ...at }) => ({ ...at, into: [-into[0], -into[1]] as const }))),
  door: () => [shadowEdge({ x: 475, y: 325 }, 625, 375, [-1, 1]), shadowEdge({ x: 475, y: 325 }, 625, 475, [1, -1])],
};

function shadowEdge(from: { x: number; y: number }, x: number, y: number, towards: [number, number]) {
  const length = Math.hypot(x - from.x, y - from.y);
  const [ux, uy] = [(x - from.x) / length, (y - from.y) / length];
  const side = Math.sign(-uy * towards[0] + ux * towards[1]);
  return Array.from({ length: 50 }, (_, i) => ({ x: x + ux * (i + 2), y: y + uy * (i + 2), into: [-uy * side, ux * side] as const }));
}

/** For each point of those edges, how far in from it the darkness is half gone: 0 where the edge is hard. */
export function joins(name: SceneName): number[][] {
  const { scene, look } = stage(name);
  const { coverage, darkness } = look(scene.from[0], null);
  const [seen, dark] = [pixelsOf(coverage), pixelsOf(darkness)];
  const at = (data: Uint8ClampedArray, x: number, y: number) => {
    const [px, py] = [Math.floor(x - 0.5), Math.floor(y - 0.5)];
    const [fx, fy] = [x - 0.5 - px, y - 0.5 - py];
    const value = (dx: number, dy: number) => data[((py + dy) * W + px + dx) * 4 + 3];
    return (value(0, 0) * (1 - fx) + value(1, 0) * fx) * (1 - fy) + (value(0, 1) * (1 - fx) + value(1, 1) * fx) * fy;
  };
  return JOINS[name]!().map((edge) => edge.map(({ x, y, into }) => {
    for (let off = 12; off > 0; off -= 0.25) {
      const [px, py] = [x + into[0] * off, y + into[1] * off];
      const lit = at(seen, px, py);
      if (at(dark, px, py) - (255 - lit) >= lit / 2) return off;
    }
    return 0;
  }));
}

/** Pixels of the scene, looked at from AWAY, darker than the ground 5 px off on every side: a line drawn over ground in sight. */
export function lines(name: SceneName): number {
  const shown = pixelsOf(stage(name).look(AWAY, null).shown);
  let count = 0;
  for (let y = 5; y < H - 5; y++) {
    for (let x = 5; x < W - 5; x++) {
      const around = [[5, 0], [4, 4], [0, 5], [-4, 4], [-5, 0], [-4, -4], [0, -5], [4, -4]].map(([dx, dy]) => shown[((y + dy) * W + x + dx) * 4 + 1]);
      if (shown[(y * W + x) * 4 + 1] < Math.min(...around) - 8) count += 1;
    }
  }
  return count;
}

/** On a map too big for canvases of its size, with nothing remembered: how many of the pixels far from a torch are not dark. */
export function bigMap(): { size: number; lit: number } {
  const [cols, rows] = [130, 100];
  const viewport: Viewport = { zoom: 1, panOffset: { x: 0, y: 0 }, gridSize: GRID, mapWidth: cols, mapHeight: rows };
  const token = { id: 'viewer', position: { x: 10, y: 89 }, size: { width: 1, height: 1 }, sightRadius: 0 } as unknown as Token;
  const lights: LightSource[] = [{ id: 'torch', x: 525, y: 525, brightRadius: 4, dimRadius: 7, color: '#ff8800', enabled: true }];
  const holder = () => ({ current: null as HTMLCanvasElement | null });
  const lightingCanvas = holder();
  const shown = canvas(cols, rows);
  const ctx = shown.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, cols, rows);
  ctx.scale(1 / GRID, 1 / GRID);
  drawDynamicLighting(ctx, {
    lightingCanvas, coverageCanvas: holder(), lightCanvas: holder(), edgeCanvas: holder(), blurCanvas: holder(), wideCanvas: holder(), greyCanvas: holder(),
    ...computeVisionState([token], lights, [], viewport, {}), myTokens: [token], enabledLights: lights, globalIllumination: false,
    explored: null, ground: null, compositeCache: { current: null },
  }, viewport);
  const data = pixelsOf(shown);
  let lit = 0;
  for (let i = 0; i < cols * rows; i++) if (Math.hypot((i % cols) + 0.5 - 10.5, Math.floor(i / cols) + 0.5 - 10.5) > 9 && data[i * 4 + 1] > 20) lit += 1;
  return { size: lightingCanvas.current!.width / (cols * GRID), lit };
}

/** All of the map remembered and looked at from AWAY: what shows where the quarters of the grey ground have their marks, inside the map, and beside each. */
export function marks(): Array<{ at: number; beside: number }> {
  const raster = partRaster(MAP);
  const parts = emptyParts(raster);
  addRuns(parts, [0, raster.cols * raster.rows], raster.cols * raster.rows);
  const { shown } = stage('darkvision').look(AWAY, createMemoryPainter()({ ...raster, parts }, [], { w: W, h: H }));
  return [[W / 2, 0], [0, H / 2], [W / 2, H / 2]].map(([x, y]) => ({ at: shownAt(shown, { x, y }), beside: shownAt(shown, { x: x + 3, y: y + 3 }) }));
}

/**
 * A token with a torch dragged past two walls, through ground that is remembered, with a second torch far off that moves too, on a big map:
 * how many colour values differ between the drawing step by step and the one drawn at once, how many the drag changed,
 * and how many differ where the browser emptied the darkness or a quarter of the grey ground under way.
 */
export async function dragged(): Promise<{ off: number; changed: number; emptied: Record<'lightingCanvas' | 'greyCanvas', number> }> {
  const [cols, rows] = [64, 48];
  const viewport: Viewport = { zoom: 1, panOffset: { x: 0, y: 0 }, gridSize: GRID, mapWidth: cols, mapHeight: rows };
  const [w, h] = [cols * GRID, rows * GRID];
  const walls = [[1525, 900, 1525, 1300], [1675, 1100, 2000, 1250]].map(([x1, y1, x2, y2], i): WallSegment => ({ id: `w${i}`, x1, y1, x2, y2, type: 'wall' }));
  const viewer = { id: 'viewer', position: { x: 28, y: 20 }, size: { width: 1, height: 1 }, sightRadius: 2 } as unknown as Token;
  const raster = partRaster({ width: cols, height: rows });
  const parts = emptyParts(raster);
  for (let row = 40; row < 300; row++) addRuns(parts, [row * raster.cols + 40, 400], raster.cols * raster.rows);
  const explored = createMemoryPainter()({ ...raster, parts }, walls, { w, h });
  const paintGround: NonNullable<LightingDrawState['ground']> = (ctx) => {
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#888';
    for (let x = 0; x < w; x += 100) ctx.fillRect(x, 0, 50, h);
  };
  const map = () => {
    const vision = createVisionCache();
    const holder = () => ({ current: null as HTMLCanvasElement | null });
    const state = {
      lightingCanvas: holder(), coverageCanvas: holder(), lightCanvas: holder(), edgeCanvas: holder(), blurCanvas: holder(), wideCanvas: holder(), greyCanvas: holder(),
      compositeCache: { current: null }, explored, ground: paintGround, darkness: [{ kind: 'circle', centre: { x: 1500, y: 1400 }, radius: 80 }] as AreaOutline[],
    };
    const shown = canvas(w, h);
    const draw = (x: number) => {
      const lights: LightSource[] = [[x, 1175], [x + 900, 1700]].map(([lx, ly], i) => ({ id: `l${i}`, x: lx, y: ly, brightRadius: 3, dimRadius: 6, color: '#ff8800', enabled: true }));
      const ctx = shown.getContext('2d')!;
      paintGround(ctx, viewport, { minX: 0, minY: 0, maxX: w, maxY: h });
      drawDynamicLighting(ctx, {
        ...state, ...vision.compute([viewer], lights, walls, viewport, {}), myTokens: [viewer], enabledLights: lights, globalIllumination: false,
      }, viewport);
      return pixelsOf(shown);
    };
    return { draw, state };
  };
  const differ = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
    let count = 0;
    for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 8) count += 1;
    return count;
  };
  const drag = map();
  const first = drag.draw(1310);
  let last = first;
  for (let x = 1345; x < 1800; x += 35) last = drag.draw(x);
  const whole = map().draw(1765);
  const emptied = { lightingCanvas: 0, greyCanvas: 0 };
  for (const key of ['lightingCanvas', 'greyCanvas'] as const) {
    const { draw, state } = map();
    draw(1310);
    draw(1345);
    const { current } = state[key];
    current!.getContext('2d')!.clearRect(0, 0, current!.width, current!.height);
    draw(1380);
    await new Promise((resolve) => { setTimeout(resolve, LOOK_EVERY_MS); });
    emptied[key] = differ(draw(1765), whole);
  }
  return { off: differ(last, whole), changed: differ(first, last), emptied };
}
