// ============================================
// Dynamic lighting layer — opaque darkness with the coverage mask
// subtracted (offscreen compositing: bright 1.0, dim 0.5, dim + dim =
// bright), warm token/light glows, and the GM's light-source icons.
//
// Pure: no React. The offscreen canvases persist between frames
// (allocating ~5MB per frame causes GC jank), so the caller passes
// mutable holders that this module fills/reuses. The map-space ones are
// drawn again only when what they are made from changes (compositeCache).
// ============================================

import type { Token } from '@/types';
import type { LightSource } from '@/types/walls';
import type { LightToolMode } from '@/components/campaign/GmLightControls';
import { mapSizePx, viewportFrame, type Viewport } from './types';
import { GRID_TYPES, tokenCentre, type GridType } from '@/utils/tokenCentre';
import { sightTokens, type VisionSource } from '../vision';
import type { MemoryPicture } from '../exploration';
import { drawSaved, withinBackingLimit } from '../layerCanvas';
import { releaseCanvas } from '../paint/blankPicture';
import { holdsMark, LOOK_EVERY_MS, markCanvas } from '../canvasMark';
import { BRIGHT, DIM, sensesOf } from '@/utils/visibilityRule';
import { pointInArea, sightTest, traceArea, type AreaOutline, type Pt } from '@/utils/areaGeometry';
import { insidePolygon } from '@/utils/raycasting';
import { flickers, paintGlow, placeFlames, type Flame } from './fireGlow';
import { keptRadialGradient } from './keptGradient';

/** Mutable holder for a persistent offscreen canvas (a React ref works). */
export interface CanvasHolder {
  current: HTMLCanvasElement | null;
}

/** Draws the terrain through a context set to map pixels. `visible` is the part wanted, `viewport.zoom` the one its lines keep their width at. */
export type PaintGround = (ctx: CanvasRenderingContext2D, viewport: Viewport, visible: { minX: number; minY: number; maxX: number; maxY: number }) => void;

export interface LightingDrawState {
  /** Tokens whose vision contributes coverage (the viewer's tokens). */
  myTokens: readonly Token[];
  enabledLights: readonly LightSource[];
  /** Precomputed via computeVisionState — order must match inputs. */
  tokenVision: readonly VisionSource[];
  /**
   * Line of sight per viewer token, unbounded by sight radius. Light is only
   * allowed to reveal ground inside this — see the clip below.
   */
  tokenSight: readonly VisionSource[];
  lightVision: readonly VisionSource[];
  /** Everything in line of sight counts as lit; the map's setting. */
  globalIllumination: boolean;
  /**
   * Magical darkness on the map (utils/areaGeometry.ts darknessOutlines), the
   * same array while it is the same: global light, darkvision and light do not
   * work in it, and darkvision does not reach past it (utils/visibilityRule.ts).
   */
  darkness?: readonly AreaOutline[];
  /**
   * Fog on the map no line of sight crosses (utils/areaGeometry.ts fogAreas), the same array while it is the same: no
   * viewer sees into it, past it or out of it but by blindsight (utils/visibilityRule.ts fogHides). Left out in the GM's view.
   */
  fog?: readonly AreaOutline[];
  /**
   * Persistent offscreen canvases (fog composite + light coverage + sight
   * mask), the size of the map in map pixels, or smaller on a map over
   * MAX_BACKING_PIXELS (map/layerCanvas.ts). They are drawn into in map
   * pixels through their scale, and drawn from at the map's size.
   */
  lightingCanvas: CanvasHolder;
  coverageCanvas: CanvasHolder;
  lightCanvas: CanvasHolder;
  /**
   * Explored memory (map/exploration.ts memoryPicture), or null when there is
   * nothing to remember. Remembered ground shows as a grey, darker copy of the
   * terrain until it is in sight again.
   */
  explored: MemoryPicture | null;
  /**
   * Draws the terrain layer as this viewer has it, in map pixels: what the remembered
   * ground is a copy of. The same function while the picture is the same; null where nothing is remembered.
   */
  ground: PaintGround | null;
  /** The view is on its way: the remembered ground keeps the zoom it was drawn at until it rests. */
  moving?: boolean;
  /**
   * Scratch canvases for the soft edge, half the composite's size, allocated on first use.
   * In between, they and greyCanvas hold the remembered ground, a quarter of the map each.
   */
  edgeCanvas: CanvasHolder;
  blurCanvas: CanvasHolder;
  wideCanvas: CanvasHolder;
  /** The remembered ground's fourth quarter, allocated on first use. */
  greyCanvas: CanvasHolder;
  /**
   * What the lighting canvases were last drawn from (a React ref works).
   * While it matches, they are reused, so a pan, a ping or a ruler step
   * repaints the overlay without drawing them again.
   */
  compositeCache: CompositeHolder;
  /**
   * The GM's lighting preview (map/gmView.ts): no viewer token, the whole map
   * passed as the one sight, and the darkness drawn at GM_PREVIEW_DARKNESS_ALPHA
   * so unlit ground stays readable. Never set for a player.
   */
  gmPreview?: boolean;
  /** The layer of the flickering fire light (fireGlow.ts); without one every glow is drawn still. */
  flames?: HTMLElement | null;
  /** Reduced motion: no light flickers. */
  still?: boolean;
}

type Size = { width: number; height: number };
/** A box of the map, in map pixels. */
type Part = { x: number; y: number; w: number; h: number };
const wholeMap = (viewport: Viewport): Part => ({ x: 0, y: 0, ...mapSizePx(viewport) });

/** What decides the ground a viewer sees, and the canvases it is worked out on. */
type CoverageState = Pick<LightingDrawState, 'myTokens' | 'enabledLights' | 'tokenVision' | 'tokenSight' | 'lightVision' | 'globalIllumination' | 'darkness' | 'fog'
  | 'lightingCanvas' | 'coverageCanvas' | 'lightCanvas'>;

/** How dark the GM's lighting preview draws unlit ground: lit and dark tell apart, and both show. */
export const GM_PREVIEW_DARKNESS_ALPHA = 0.6;

/**
 * What the map-space lighting composite is made from, compared by value from
 * one frame to the next. Fog is drawn apart and is not part of it.
 */
export interface LightingComposite {
  /** The three canvases it is drawn into; new ones start empty. */
  canvases: readonly HTMLCanvasElement[];
  /**
   * Every sight, darkvision and light polygon, by identity: the vision cache
   * keeps each one until its source moves or the walls change.
   */
  polygons: readonly VisionSource['poly'][];
  /** Each enabled light's x, y, bright radius and dim radius. */
  lights: readonly number[];
  /** Each viewer token's position, size and senses (darkvision, blindsight, truesight, ignores darkness), for the square it always sees and what its senses reach. */
  viewers: readonly number[];
  globalIllumination: boolean;
  /** The magical darkness, by identity. */
  darkness: readonly AreaOutline[] | undefined;
  /** The fog, by identity. */
  fog: readonly AreaOutline[] | undefined;
  /** The explored memory's picture, by identity: it is made again when the memory changes. */
  explored: MemoryPicture | null;
  /** The map's width and height in squares, its grid size, and its grid type (0 square, 1 pointy, 2 flat) and offset. */
  map: readonly number[];
  /** Worked out with it, not compared: which of the enabled lights' glows are drawn over it. By place in the list, so a light's new colour shows at once. */
  glowing?: readonly boolean[];
  /** What each quarter of the remembered ground was last drawn from, not compared: empty until it comes on screen. */
  quarters?: Array<{ canvas: HTMLCanvasElement; ground: PaintGround; zoom: number } | undefined>;
  /** When its canvases were last found to hold it (performance.now), not compared either; undefined asks for a look. */
  lookedAt?: number;
}

/**
 * The canvases a moved light's surroundings are drawn on, one window at a time
 * (drawMoved): scratch as the lighting canvases and the soft edge's three, given
 * back when the whole composite is next drawn, or with the map (releaseMoving).
 */
const moving = {
  lightingCanvas: { current: null } as CanvasHolder,
  coverageCanvas: { current: null } as CanvasHolder,
  lightCanvas: { current: null } as CanvasHolder,
  edgeCanvas: { current: null } as CanvasHolder,
  blurCanvas: { current: null } as CanvasHolder,
  wideCanvas: { current: null } as CanvasHolder,
};
export function releaseMoving(): void {
  for (const holder of Object.values(moving)) {
    if (holder.current) releaseCanvas(holder.current);
    holder.current = null;
  }
  lastSight = null;
}

/** The sides of such a window, in the composite's pixels. */
const WINDOW = 1024;

/** Mutable holder for the last composite's inputs (a React ref works). */
export interface CompositeHolder {
  current: LightingComposite | null;
}

/**
 * Canvases the browser has given back blank. A 2D canvas whose GPU context
 * was lost is empty once restored, and a cached darkness drawn from it would
 * show a player the whole map, so the composite is drawn again.
 */
const blanked = new WeakSet<HTMLCanvasElement>();

function ensureCanvas(holder: CanvasHolder, w: number, h: number): HTMLCanvasElement {
  if (!holder.current || holder.current.width !== w || holder.current.height !== h) {
    if (holder.current) releaseCanvas(holder.current);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.addEventListener('contextrestored', () => blanked.add(canvas));
    holder.current = canvas;
  }
  return holder.current;
}

function compositeOf(state: LightingDrawState, viewport: Viewport, canvases: readonly HTMLCanvasElement[]): LightingComposite {
  const polygons: VisionSource['poly'][] = [];
  for (const sources of [state.tokenSight, state.tokenVision, state.lightVision]) {
    for (const source of sources) polygons.push(source.poly);
  }
  const lights: number[] = [];
  for (const light of state.enabledLights) lights.push(light.x, light.y, light.brightRadius, light.dimRadius);
  const viewers: number[] = [];
  for (const token of state.myTokens) {
    // Position and size for the square it always sees; its senses beyond the radius the vision cache keys on.
    const s = sensesOf(token, viewport.gridSize);
    viewers.push(token.position.x, token.position.y, token.size.width, token.size.height, s.darkvisionPx, s.blindsightPx ?? 0, s.truesightPx ?? 0, s.ignoresDark ? 1 : 0);
  }
  return {
    canvases,
    polygons,
    lights,
    viewers,
    globalIllumination: state.globalIllumination,
    darkness: state.darkness,
    fog: state.fog,
    explored: state.explored,
    map: [viewport.mapWidth, viewport.mapHeight, viewport.gridSize, GRID_TYPES.indexOf(viewportFrame(viewport).gridType as GridType), viewport.gridOffsetX ?? 0, viewport.gridOffsetY ?? 0],
  };
}

function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((item, i) => item === b[i]);
}

function sameComposite(a: LightingComposite | null, b: LightingComposite): boolean {
  return sameButLights(a, b) && sameItems(a.polygons, b.polygons) && sameItems(a.lights, b.lights);
}

/** All the same but where lights are and what they reach; as many of them. */
function sameButLights(a: LightingComposite | null, b: LightingComposite): a is LightingComposite {
  if (a === null || a.lights.length !== b.lights.length || a.polygons.length !== b.polygons.length) return false;
  // The lights' polygons come last, one each.
  const others = b.polygons.length - b.lights.length / 4;
  return sameItems(a.canvases, b.canvases)
    && sameItems(a.polygons.slice(0, others), b.polygons.slice(0, others))
    && sameItems(a.viewers, b.viewers)
    && a.globalIllumination === b.globalIllumination
    && a.darkness === b.darkness
    && a.fog === b.fog
    && a.explored === b.explored
    && sameItems(a.map, b.map);
}

/** Points on an outline's edge, for a hull of the area: a curve's rim is taken just outside it, so a shadow never falls short. */
function outlinePoints(outline: AreaOutline): Pt[] {
  if (outline.kind === 'polygon') return outline.points;
  const STEPS = 48;
  const r = outline.radius / Math.cos(Math.PI / STEPS);
  if (outline.kind === 'circle') {
    return Array.from({ length: STEPS }, (_, i) => ({
      x: outline.centre.x + Math.cos((i / STEPS) * 2 * Math.PI) * r,
      y: outline.centre.y + Math.sin((i / STEPS) * 2 * Math.PI) * r,
    }));
  }
  const arc = Array.from({ length: STEPS / 2 + 1 }, (_, i) => {
    const a = outline.from + ((outline.to - outline.from) * i) / (STEPS / 2);
    return { x: outline.centre.x + Math.cos(a) * r, y: outline.centre.y + Math.sin(a) * r };
  });
  return [outline.centre, ...arc];
}

/** The convex hull of some points (Andrew's monotone chain). */
function hull(points: Pt[]): Pt[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: Pt[]) => {
    const h: Pt[] = [];
    for (const q of list) {
      while (h.length >= 2 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/**
 * The ground darkvision cannot make out from `from` because an area of
 * magical darkness is in the way: the area and all that lies behind it, as a
 * convex polygon. `far` is further than any point of the map. The rule it
 * draws (visibilityRule.ts crossesDarkness) asks point by point whether the
 * line to it crosses the area, which is the same ground.
 */
// shortcut: assumes a convex area (cube, sphere, cone and line all are); a concave shape would need a shadow per edge.
function darknessShadow(from: Pt, outline: AreaOutline, far: number): Pt[] {
  const edge = outlinePoints(outline);
  const cast = edge.map((q) => {
    const d = Math.hypot(q.x - from.x, q.y - from.y) || 1;
    return { x: from.x + ((q.x - from.x) / d) * far, y: from.y + ((q.y - from.y) / d) * far };
  });
  return hull([...edge, ...cast]);
}

/**
 * What fog hides from a viewer at `from`: the shadow of each area of it, or everything where the viewer stands in one, as
 * visibilityRule.ts fogHides asks it point by point.
 */
function fogShadows(from: Pt, fog: readonly AreaOutline[], far: number): Pt[][] | 'all' {
  return fog.some((o) => pointInArea(o, from)) ? 'all' : fog.map((o) => darknessShadow(from, o, far));
}

/** The box nothing of the coverage lies outside of: each viewer's line of sight, its blindsight, which goes through walls, and its own square. */
export function sightBox(myTokens: readonly Token[], tokenSight: readonly VisionSource[], viewport: Viewport): { left: number; top: number; right: number; bottom: number; width: number; height: number } {
  const { w: width, h: height } = mapSizePx(viewport);
  const box = { left: width, top: height, right: 0, bottom: 0, width, height };
  const add = (x: number, y: number, by = 0) => {
    box.left = Math.min(box.left, x - by);
    box.right = Math.max(box.right, x + by);
    box.top = Math.min(box.top, y - by);
    box.bottom = Math.max(box.bottom, y + by);
  };
  for (const { poly } of tokenSight) for (const p of poly.points) add(p.x, p.y);
  for (const token of myTokens) {
    const { x, y } = tokenCentre(token, viewportFrame(viewport));
    add(x, y, Math.max((Math.max(token.size.width, token.size.height) / 2) * viewport.gridSize, sensesOf(token, viewport.gridSize).blindsightPx ?? 0));
  }
  return box;
}

/** The edge of a light's zone, and the glow round a viewer's own token. */
const ZONE_FADE = [[0, 'rgba(255, 255, 255, 0.5)'], [1, 'rgba(255, 255, 255, 0)']] as const;
const TORCH_GLOW = [[0, 'rgba(255, 200, 100, 0.10)'], [1, 'rgba(255, 200, 100, 0)']] as const;

/** Which lights glow on the map as this viewer has it: with fog, only those whose middle one of the viewers sees past it. */
function glowingLights(state: LightingDrawState): readonly boolean[] | undefined {
  const { fog = [] } = state;
  if (fog.length === 0) return undefined;
  const between = sightTest([], fog.map((outline) => ({ outline })))?.fogBetween;
  return state.enabledLights.map((l) => state.tokenSight.some(({ poly, cx, cy }) => poly.points.length >= 3 && insidePolygon({ x: l.x, y: l.y }, poly) && !between?.({ x: cx, y: cy }, l)));
}

/** A shadow narrower than this, in map pixels, is not drawn: a wall seen edge-on would lay a dark line over lit ground as far as sight goes. */
const THIN_SHADOW_PX = 3;

/**
 * What is worked out from a polygon is kept with it: at a token's step one of them is new, and the hundred lights' are as they
 * were. Worked out again for all, each step left some 15 MB behind on a large map.
 */
const withoutThin = new WeakMap<VisionSource['poly'], VisionSource['poly']>();
const wallsBack = new WeakMap<VisionSource['poly'], Map<string, VisionSource['poly']>>();

const outlines = new WeakMap<VisionSource['poly'], Path2D>();
/** The box round each, once: the mist has the glows drawn ten times a second. */
const boxes = new WeakMap<VisionSource['poly'], { left: number; right: number; top: number; bottom: number }>();
function boxOf(poly: VisionSource['poly']): { left: number; right: number; top: number; bottom: number } {
  let box = boxes.get(poly);
  if (!box) {
    box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
    for (const { x, y } of poly.points) {
      if (x < box.left) box.left = x;
      if (x > box.right) box.right = x;
      if (y < box.top) box.top = y;
      if (y > box.bottom) box.bottom = y;
    }
    boxes.set(poly, box);
  }
  return box;
}
/** The outline of all sight together, as the glows were last clipped to it. */
let lastSight: { of: VisionSource['poly'][]; path: Path2D } | null = null;

function tracePoly(c: CanvasRenderingContext2D | Path2D, { points }: VisionSource['poly']): void {
  c.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) c.lineTo(points[i].x, points[i].y);
  c.closePath();
}

/** Fill a polygon, or clip to it: as one path that is kept with it, not point by point each time. */
function onPath(c: CanvasRenderingContext2D, poly: VisionSource['poly'], use: 'fill' | 'clip'): void {
  if (typeof Path2D === 'function') {
    let path = outlines.get(poly);
    if (!path) {
      outlines.set(poly, path = new Path2D());
      tracePoly(path, poly);
    }
    c[use](path);
    return;
  }
  c.beginPath();
  tracePoly(c, poly);
  c[use]();
}
const fillPoly = (c: CanvasRenderingContext2D, poly: VisionSource['poly']) => onPath(c, poly, 'fill');
const clipPoly = (c: CanvasRenderingContext2D, poly: VisionSource['poly']) => onPath(c, poly, 'clip');

/** A source's polygon without its thin shadows: the points nearer than both the point before and the point after them, where those two lie that close. */
function withoutThinShadows(source: VisionSource): VisionSource {
  let poly = withoutThin.get(source.poly);
  if (!poly) withoutThin.set(source.poly, poly = cutThinShadows(source));
  return poly === source.poly ? source : { ...source, poly };
}

function cutThinShadows(source: VisionSource): VisionSource['poly'] {
  const { poly: { points }, cx, cy } = source;
  const far = points.map((p) => Math.hypot(p.x - cx, p.y - cy));
  const kept: Pt[] = [];
  for (let i = 0; i < points.length; i++) {
    kept.push(points[i]);
    let nearest = Infinity;
    let past = i;
    for (let j = i + 1; j < points.length; j++) {
      const [a, b] = [points[i], points[j]];
      const across = Math.abs((a.x - cx) * (b.y - cy) - (a.y - cy) * (b.x - cx)) / Math.min(far[i], far[j]);
      if (!(across < THIN_SHADOW_PX)) break;
      if (nearest < Math.min(far[i], far[j]) - THIN_SHADOW_PX) past = j;
      nearest = Math.min(nearest, far[j]);
    }
    if (past > i) i = past - 1;
  }
  return kept.length === points.length ? source.poly : { points: kept };
}

/**
 * A source's polygon with the walls it ends at moved further back, and all else in place: its shadows run along the same
 * lines, and the rim of its reach (`reachPx`, 0 without one) stays. `blur` is how far the soft edge looks around. Beside
 * the start of a shadow at a wall's end a wedge is added, so that the shadow's edge softens little by little from there.
 */
function withWallsBack(source: VisionSource, blur: number, reachPx: number): VisionSource {
  let known = wallsBack.get(source.poly);
  if (!known) wallsBack.set(source.poly, known = new Map());
  const key = `${blur} ${reachPx}`;
  let poly = known.get(key);
  if (!poly) known.set(key, poly = moveWallsBack(source, blur, reachPx));
  return { ...source, poly };
}

function moveWallsBack(source: VisionSource, blur: number, reachPx: number): VisionSource['poly'] {
  const { poly: { points }, cx, cy } = source;
  const back = 1.1 * blur;
  const wedge = { along: 6 * blur, across: 0.6 * blur };
  const moved: Pt[] = [];
  const edges = points.map((p, i) => {
    const q = points[(i + 1) % points.length];
    const a = { x: p.x - cx, y: p.y - cy, r: Math.hypot(p.x - cx, p.y - cy) };
    const b = { x: q.x - cx, y: q.y - cy, r: Math.hypot(q.x - cx, q.y - cy) };
    const cross = Math.abs(a.x * b.y - a.y * b.x);
    // The side of a shadow runs away from the source: the edges around it join it up.
    const side = cross < Math.min(a.r, b.r) || cross < 2e-4 * a.r * b.r;
    return { a, b, side, k: 1 + back / (cross / (Math.hypot(b.x - a.x, b.y - a.y) || 1)) };
  });
  const push = (x: number, y: number) => moved.push({ x: cx + x, y: cy + y });
  edges.forEach(({ a, b, side, k }, i) => {
    if (!side) {
      // Where the wall further back crosses the rim it has a corner of its own.
      const [dx, dy] = [b.x - a.x, b.y - a.y];
      const long = Math.hypot(dx, dy) || 1;
      const foot = -(a.x * dx + a.y * dy) / long;
      const away = Math.sqrt(Math.max(0, (reachPx / k) ** 2 - ((a.x * dy - a.y * dx) / long) ** 2));
      const corners = [foot - away, foot + away].filter((at) => away > 0 && at > 0 && at < long);
      for (const p of [a, ...corners.map((at) => ({ x: a.x + (dx * at) / long, y: a.y + (dy * at) / long, r: reachPx / k })), b]) {
        const by = reachPx > 0 ? Math.min(k, Math.max(1, reachPx / p.r)) : k;
        push(p.x * by, p.y * by);
      }
      return;
    }
    if (Math.abs(a.r - b.r) < blur) return;
    // The wall's end is the nearer point, and the shadow lies on the side of the wall's own edge.
    const [end, wall, turn] = a.r < b.r ? [a, edges[(i + edges.length - 1) % edges.length], -1] : [b, edges[(i + 1) % edges.length], 1];
    if (wall.side || (wall.k - 1) * end.r >= wedge.along) return;
    const [ux, uy] = [end.x / end.r, end.y / end.r];
    const tip = [end.x + ux * wedge.along, end.y + uy * wedge.along] as const;
    const foot = [end.x - uy * turn * wedge.across, end.y + ux * turn * wedge.across] as const;
    for (const [x, y] of turn > 0 ? [tip, foot] : [foot, tip]) push(x, y);
  });
  return { points: moved };
}

/** How far the darkness's edge is softened, in squares: 4 CSS pixels where a square is 50. */
const EDGE_BLUR_SQUARES = 0.08;
/** Shifted copies the blur is the mean of: 17, because 255 / 17 is whole. */
const BLUR_COPIES = 17;

/** How far the zoom may be from the one a quarter was drawn at, its grid lines that much thinner or thicker. */
const GREY_ZOOM_STEP = 1.1;

/** Empty a box of a canvas and draw in it alone, with `keepFirst` its first pixel left as it is: a mark put back there would hide that the rest is gone. */
function redrawBox(ctx: CanvasRenderingContext2D, [x, y, w, h]: readonly [number, number, number, number], keepFirst: boolean, draw: () => void): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  drawSaved(ctx, () => {
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    if (keepFirst && x === 0 && y === 0) ctx.rect(0, 0, 1, 1);
    ctx.clip('evenodd');
    ctx.globalCompositeOperation = 'source-over';
    ctx.clearRect(x, y, w, h);
    draw();
  });
}

/** Draw the grey copy of the ground, masked, in `box` of the composite's pixels on a quarter whose corner is at `left` and `top`. */
function paintGrey(ctx: CanvasRenderingContext2D, state: LightingDrawState, ground: PaintGround, viewport: Viewport, size: Size, box: Part, { left, top }: { left: number; top: number }, keepFirst: boolean): void {
  const { w: mapWidthPx, h: mapHeightPx } = mapSizePx(viewport);
  const [scaleX, scaleY] = [size.width / mapWidthPx, size.height / mapHeightPx];
  const at = [box.x - left, box.y - top, box.w, box.h] as const;
  redrawBox(ctx, at, keepFirst, () => {
    drawSaved(ctx, () => {
      ctx.setTransform(scaleX, 0, 0, scaleY, -left, -top);
      // A square more on each side, for the width of a line next to the seam.
      const more = viewport.gridSize;
      ground(ctx, viewport, { minX: box.x / scaleX - more, minY: box.y / scaleY - more, maxX: (box.x + box.w) / scaleX + more, maxY: (box.y + box.h) / scaleY + more });
    });
    ctx.globalCompositeOperation = 'saturation';
    ctx.fillStyle = '#808080';
    ctx.fillRect(...at);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = 'rgba(15, 12, 25, 0.65)';
    ctx.fillRect(...at);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(state.lightCanvas.current!, -left, -top);
  });
}

/**
 * Remembered ground as a grey, darker copy of the terrain, kept only where the
 * viewer cannot see now; the darkness laid over it leaves out what is
 * remembered. The copy is kept, already masked, in map space at the lighting
 * canvases' size, so moving the view draws it and no more. It is in quarters,
 * because three canvases of that size are free between two composites.
 * False where a quarter just drawn does not hold: the darkness has a hole there.
 */
function drawRemembered(ctx: CanvasRenderingContext2D, state: LightingDrawState, ground: PaintGround, viewport: Viewport, size: Size): boolean {
  const { w: mapWidthPx, h: mapHeightPx } = mapSizePx(viewport);
  const [halfW, halfH] = [Math.ceil(size.width / 2), Math.ceil(size.height / 2)];
  const quarters = (state.compositeCache.current!.quarters ??= []);
  const { a: scale, e: panX, f: panY } = ctx.getTransform();
  // The quarters meet on a whole pixel of the screen: half-covered on both sides, the seam would let the map through.
  const xs = [panX, Math.round(panX + (scale * mapWidthPx * halfW) / size.width), panX + scale * mapWidthPx];
  const ys = [panY, Math.round(panY + (scale * mapHeightPx * halfH) / size.height), panY + scale * mapHeightPx];
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  for (const [i, holder] of [state.edgeCanvas, state.blurCanvas, state.wideCanvas, state.greyCanvas].entries()) {
    const [col, row] = [i % 2, i >> 1];
    const [x, y, w, h] = [xs[col], ys[row], xs[col + 1] - xs[col], ys[row + 1] - ys[row]];
    if (x >= ctx.canvas.width || y >= ctx.canvas.height || x + w <= 0 || y + h <= 0) continue;
    const [left, top] = [col * halfW, row * halfH];
    const grey = ensureCanvas(holder, halfW, halfH);
    const greyCtx = grey.getContext('2d')!;
    if (greyCtx.isContextLost?.()) return false;
    const drawn = blanked.delete(grey) ? undefined : quarters[i];
    const off = drawn ? Math.max(viewport.zoom / drawn.zoom, drawn.zoom / viewport.zoom) : 0;
    if (drawn?.canvas !== grey || drawn.ground !== ground || (off > GREY_ZOOM_STEP && !state.moving)) {
      quarters[i] = undefined;
      paintGrey(greyCtx, state, ground, viewport, size, { x: left, y: top, w: halfW, h: halfH }, { left, top }, false);
      markCanvas(greyCtx);
      // Emptied, the mask would have left the quarter empty under its mark.
      if (!holdsMark(grey) || !holdsMark(state.lightCanvas.current!)) return false;
      quarters[i] = { canvas: grey, ground, zoom: viewport.zoom };
    }
    // The last column and row may be a pixel short of a quarter.
    ctx.drawImage(grey, 0, 0, Math.min(halfW, size.width - left), Math.min(halfH, size.height - top), x, y, w, h);
  }
  return true;
}

/** The whole map dark. */
export function drawAllDark(ctx: CanvasRenderingContext2D, viewport: Viewport): void {
  const { w, h } = mapSizePx(viewport);
  ctx.save();
  ctx.fillStyle = 'rgba(15, 12, 25, 1)';
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

/** Whether the darkness, the one the remembered ground is masked with and the copy of that ground still hold what was drawn on them. */
export const compositeHolds = ({ canvases: [darkness, , mask], quarters = [] }: Pick<LightingComposite, 'canvases' | 'quarters'>): boolean =>
  [darkness, mask, moving.lightingCanvas.current ?? [], moving.lightCanvas.current ?? [], ...quarters.map((quarter) => quarter?.canvas ?? [])].flat().every(holdsMark);

/**
 * Player-view darkness pass. Assumes the caller has already decided the
 * viewer should see fog (actual player, or GM in preview mode). False where
 * the browser holds back or empties a canvas it needs: all is dark then, and
 * the caller draws it again soon.
 */
export function drawDynamicLighting(
  ctx: CanvasRenderingContext2D,
  state: LightingDrawState,
  viewport: Viewport
): boolean {
  const flames: Flames = { list: [], clip: () => {}, seen: [] };
  const lit = drawLighting(ctx, state, viewport, flames);
  // No flame where the map went dark.
  if (state.flames) placeFlames(state.flames, lit ? flames.list : [], viewport.gridSize, flames.clip, flames.seen);
  return lit;
}

/** The glows drawDynamicLighting leaves to the flame layer, and the clip they are painted in. */
interface Flames {
  list: Flame[];
  clip: (ctx: CanvasRenderingContext2D) => void;
  seen: readonly unknown[];
}

function drawLighting(ctx: CanvasRenderingContext2D, state: LightingDrawState, viewport: Viewport, flames: Flames): boolean {
  const { w: mapWidthPx, h: mapHeightPx } = mapSizePx(viewport);

  // Nobody on the map to look through: full darkness, whatever the lights.
  // A light is not a viewer, and the server sends this player nothing.
  if (state.myTokens.length === 0 && !state.gmPreview) {
    drawAllDark(ctx, viewport);
    return true;
  }

  // Each lighting canvas holds the map at one pixel per map pixel, or fewer
  // on a map too big for one canvas; the scale makes them the same to draw.
  const size = withinBackingLimit(mapWidthPx, mapHeightPx);
  const offscreen = ensureCanvas(state.lightingCanvas, size.width, size.height);
  const coverage = ensureCanvas(state.coverageCanvas, size.width, size.height);
  const lightLayer = ensureCanvas(state.lightCanvas, size.width, size.height);

  // The composite is in map space, so it stays as it is while the view moves;
  // it is drawn again only when something it is made from changes.
  const composite = compositeOf(state, viewport, [offscreen, coverage, lightLayer]);
  let blank = false;
  for (const canvas of composite.canvases) {
    // Taken by the browser and not given back yet, it takes nothing and draws as nothing: a darkness with holes, or none.
    if (canvas.getContext('2d')?.isContextLost?.()) {
      state.compositeCache.current = null;
      drawAllDark(ctx, viewport);
      return false;
    }
    if (blanked.delete(canvas)) blank = true;
  }
  const last = state.compositeCache.current;
  // New canvases, and those just given back, are looked at before they are trusted.
  let lookedAt = !blank && last && sameItems(last.canvases, composite.canvases) ? last.lookedAt : undefined;
  const build = () => {
    // Its first strokes go over the quarters of the last one.
    state.compositeCache.current = null;
    releaseMoving();
    drawComposite(state, viewport, size);
    markCanvas(offscreen.getContext('2d')!);
    markCanvas(lightLayer.getContext('2d')!);
    state.compositeCache.current = { ...composite, glowing: glowingLights(state) };
  };
  if (blank || !sameButLights(last, composite)) build();
  else if (!sameComposite(last, composite)) {
    // A canvas just made for this is looked at before it is trusted.
    if (!moving.lightingCanvas.current) lookedAt = undefined;
    const lost = Object.values(moving).some((holder) => holder.current?.getContext('2d')?.isContextLost?.());
    if (lost || !drawMoved(state, viewport, size, last, composite)) build();
    else state.compositeCache.current = { ...composite, glowing: glowingLights(state), quarters: last.quarters };
  }
  const now = performance.now();
  if (lookedAt === undefined || now - lookedAt >= LOOK_EVERY_MS) {
    if (!compositeHolds(state.compositeCache.current!)) {
      build();
      if (!compositeHolds(state.compositeCache.current!)) {
        state.compositeCache.current = null;
        drawAllDark(ctx, viewport);
        return false;
      }
    }
    lookedAt = now;
  }
  state.compositeCache.current!.lookedAt = lookedAt;

  // Two-zone light glow: bright inner + dim outer. Additive compositing
  // lets overlapping dim zones read as bright.
  //
  // Clipped to the viewer's line of sight for the same reason the coverage mask
  // is. Subtracting the lit ground from the fog was only half of it: this pass
  // painted the warm glow straight onto the canvas, so a lamp sealed in a room
  // still showed as a bright bloom hanging over the wall — telling a player
  // there was a light there, and roughly where, which is most of what the wall
  // was hiding. All the sight polygons go into ONE path so the clip is their
  // union rather than the last one.
  //
  // Under the remembered ground and the darkness, so it fades out with their soft
  // edge: over them it ended in a bright line where sight does.
  const traceSight = (c: CanvasRenderingContext2D | Path2D) => {
    let clipped = false;
    for (const { poly } of state.tokenSight) {
      if (poly.points.length < 3) continue;
      c.moveTo(poly.points[0].x, poly.points[0].y);
      for (let i = 1; i < poly.points.length; i++) c.lineTo(poly.points[i].x, poly.points[i].y);
      c.closePath();
      clipped = true;
    }
    // No viewer tokens means no line of sight at all, so no light is seen either.
    if (!clipped) c.rect(0, 0, 0, 0);
  };
  // Thousands of points on a large map, every flame is clipped by them, and the mist has this drawn ten times a second:
  // traced once while the sight stays the same.
  const clipGlows = (c: CanvasRenderingContext2D) => {
    if (typeof Path2D === 'function') {
      const same = lastSight?.of.length === state.tokenSight.length && state.tokenSight.every(({ poly }, i) => poly === lastSight!.of[i]);
      if (!same) {
        lastSight = { of: state.tokenSight.map(({ poly }) => poly), path: new Path2D() };
        traceSight(lastSight.path);
      }
      c.clip(lastSight!.path);
    } else {
      c.beginPath();
      traceSight(c);
      c.clip();
    }
    // Nor into fog: a glow there would tell that something in it shines.
    for (const outline of state.fog ?? []) {
      traceArea(c, outline);
      c.rect(0, 0, mapWidthPx, mapHeightPx);
      c.clip('evenodd');
    }
  };
  ctx.save();
  clipGlows(ctx);

  ctx.globalCompositeOperation = 'lighter';
  // A glow outside the box of every sight polygon is clipped away whole: no canvas for its flame.
  const boxes = state.tokenSight.filter(({ poly }) => poly.points.length >= 3).map(({ poly }) => boxOf(poly));
  const inSight = ({ x, y, brightRadius, dimRadius }: LightSource) =>
    boxes.some((b) => Math.hypot(x - Math.max(b.left, Math.min(x, b.right)), y - Math.max(b.top, Math.min(y, b.bottom))) < Math.max(brightRadius, dimRadius) * viewport.gridSize);
  const glowing = state.compositeCache.current?.glowing;
  for (const [i, light] of state.enabledLights.entries()) {
    if (glowing && !glowing[i]) continue;
    if (state.flames && !state.still && flickers(light)) {
      // In the GM's preview the flames lie over the darkness, not under it: none shows past a wall.
      // One smothered in magical darkness has none, as drawCoverage lights nothing from it.
      if (inSight(light) && !state.darkness?.some((o) => pointInArea(o, light))) flames.list.push({ light, reach: state.gmPreview ? state.lightVision[i]?.poly.points : undefined });
    } else paintGlow(ctx, light, viewport.gridSize);
  }
  // A flame lies over the darkness canvas, so it is kept out of magical darkness here, as drawCoverage keeps the light.
  flames.clip = (c) => {
    clipGlows(c);
    for (const outline of state.darkness ?? []) {
      traceArea(c, outline);
      c.rect(0, 0, mapWidthPx, mapHeightPx);
      c.clip('evenodd');
    }
  };
  flames.seen = [...state.tokenSight.map((source) => source.poly), ...(state.fog ?? []), state.darkness];
  ctx.globalCompositeOperation = 'source-over';
  ctx.restore(); // the sight clip around the light glows

  ctx.save();
  const shown = !state.explored || !state.ground || drawRemembered(ctx, state, state.ground, viewport, size);
  ctx.restore();
  if (!shown) {
    state.compositeCache.current = null;
    drawAllDark(ctx, viewport);
    return false;
  }

  ctx.save();
  ctx.globalAlpha = state.gmPreview ? GM_PREVIEW_DARKNESS_ALPHA : 1;
  ctx.drawImage(offscreen, 0, 0, mapWidthPx, mapHeightPx);
  ctx.restore();

  // Cozy torch-glow: warm radial gradient around each controlled token
  ctx.save();
  for (const token of state.myTokens) {
    const { x: cx, y: cy } = tokenCentre(token, viewportFrame(viewport));
    const glowR = Math.max(
      viewport.gridSize * 2,
      (token.sightRadius ?? 3) * viewport.gridSize * 0.25
    );
    ctx.fillStyle = keptRadialGradient(ctx, cx, cy, 0, glowR, TORCH_GLOW);
    ctx.beginPath();
    ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
  return true;
}

/**
 * The light the viewer can see and the coverage mask, `size` pixels for the
 * whole map or for `part` of it: how well lit each point is that the viewer makes out.
 */
export function drawCoverage(state: CoverageState, viewport: Viewport, size: Size, part: Part = wholeMap(viewport)): HTMLCanvasElement {
  const { w: mapWidthPx, h: mapHeightPx } = mapSizePx(viewport);
  const { x, y, w, h } = part;
  const offscreen = ensureCanvas(state.lightingCanvas, size.width, size.height);
  const coverage = ensureCanvas(state.coverageCanvas, size.width, size.height);
  const lightLayer = ensureCanvas(state.lightCanvas, size.width, size.height);
  const scaleX = size.width / w;
  const scaleY = size.height / h;

  const offCtx = offscreen.getContext('2d')!;
  offCtx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
  offCtx.translate(-x, -y);

  // ── Light coverage offscreen ────────────────────────────────────
  // Per-pixel "light intensity" map: alpha 1.0 = bright, 0.5 = dim,
  // 0 = dark. Token vision and bright zones contribute alpha 1.0; dim
  // zones contribute 0.5. Alphas sum via 'lighter' compositing and are
  // clamped at 1.0 — so two overlapping dim zones (0.5 + 0.5) become
  // bright. This is the "dim overlap → bright" house rule.
  const darkness = state.darkness ?? [];
  const farPx = Math.hypot(mapWidthPx, mapHeightPx) * 2;
  const fogBefore = state.tokenSight.map(({ cx, cy }) => fogShadows({ x: cx, y: cy }, state.fog ?? [], farPx));
  const covCtx = coverage.getContext('2d')!;
  covCtx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
  covCtx.translate(-x, -y);
  covCtx.clearRect(x, y, w, h);
  covCtx.globalCompositeOperation = 'lighter';
  covCtx.fillStyle = 'rgba(255, 255, 255, 1)';

  /** Keep only what lies outside a path: the map's rectangle and the path, even-odd. */
  const clipOutside = (c: CanvasRenderingContext2D, trace: () => void) => {
    trace();
    c.rect(0, 0, mapWidthPx, mapHeightPx);
    c.clip('evenodd');
  };
  const traceShadow = (c: CanvasRenderingContext2D, shadow: readonly Pt[]) => {
    c.beginPath();
    shadow.forEach((q, i) => (i === 0 ? c.moveTo(q.x, q.y) : c.lineTo(q.x, q.y)));
    c.closePath();
  };
  /** Draw `paint`, what viewer `i` sees, clear of the ground fog hides from it: nothing at all from inside fog. */
  const clearOfFog = (i: number, c: CanvasRenderingContext2D, paint: () => void) => {
    const hidden = fogBefore[i] ?? [];
    if (hidden === 'all') return;
    if (hidden.length === 0) { paint(); return; }
    c.save();
    for (const shadow of hidden) clipOutside(c, () => traceShadow(c, shadow));
    paint();
    c.restore();
  };

  // ── Light coverage, on its own canvas ───────────────────────────
  // Built separately so it can be intersected with the viewer's line of sight
  // before it joins the coverage mask.
  //
  // Clipping a light to its OWN polygon gives it wall shadows, which is
  // necessary but not sufficient: it says where the light falls, not who can
  // see where it falls. Adding that straight to the coverage mask meant any lit
  // ground anywhere was subtracted from the fog, so a lamp inside a sealed room
  // lit that room for a player standing outside it. Light reveals what you
  // could already have seen; it never sees on your behalf.
  const lightCtx = lightLayer.getContext('2d')!;
  lightCtx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
  lightCtx.translate(-x, -y);
  lightCtx.clearRect(x, y, w, h);
  lightCtx.globalCompositeOperation = 'lighter';

  for (let li = 0; li < state.enabledLights.length; li++) {
    const light = state.enabledLights[li];
    const poly = state.lightVision[li]?.poly;
    if (!poly || poly.points.length < 3) continue;
    // A light in magical darkness is smothered.
    if (darkness.some((o) => pointInArea(o, { x: light.x, y: light.y }))) continue;

    const dimRadiusPx = light.dimRadius * viewport.gridSize;
    const brightRadiusPx = light.brightRadius * viewport.gridSize;

    lightCtx.save();
    clipPoly(lightCtx, poly);

    // Each zone adds half, so inside the bright radius the two make a whole.
    // Its edge fades over a band centred on the radius, so bright blends into
    // dim and dim into dark, where a hard circle read as a sticker on the map.
    // Only the picture is feathered: which tokens are seen is decided by the
    // radii themselves (visibilityRule).
    const zone = (radiusPx: number) => {
      const band = Math.min(viewport.gridSize * 0.6, radiusPx * 0.35);
      const inner = radiusPx - band / 2;
      const outer = radiusPx + band / 2;
      lightCtx.fillStyle = keptRadialGradient(lightCtx, light.x, light.y, inner, outer, ZONE_FADE);
      lightCtx.beginPath();
      lightCtx.arc(light.x, light.y, outer, 0, Math.PI * 2);
      lightCtx.fill();
    };
    if (dimRadiusPx > 0) zone(dimRadiusPx);
    if (brightRadiusPx > 0) zone(brightRadiusPx);
    lightCtx.restore();
  }

  // Keep only the lit ground the viewer actually has line of sight to.
  //
  // The union of the sight polygons is built on the coverage canvas first,
  // borrowed as scratch — it is about to be cleared and rebuilt anyway, and a
  // fourth full-map canvas would cost real memory on a large map. The union has
  // to be assembled before the intersection rather than applied polygon by
  // polygon: a second `destination-in` would erase what the first had kept,
  // leaving only the overlap of two tokens' views instead of their sum.
  covCtx.globalCompositeOperation = 'source-over';
  for (const [i, { poly }] of state.tokenSight.entries()) {
    if (poly.points.length >= 3) {
      clearOfFog(i, covCtx, () => {
        fillPoly(covCtx, poly);
      });
    }
  }
  lightCtx.globalCompositeOperation = 'destination-in';
  lightCtx.drawImage(coverage, x, y, w, h);
  lightCtx.globalCompositeOperation = 'source-over';

  // ── Coverage mask proper ────────────────────────────────────────
  covCtx.clearRect(x, y, w, h);
  covCtx.globalCompositeOperation = 'lighter';

  /** Draw `paint` where magical darkness is not, and clear of the shadows given: global light, darkvision and light do not work in it. */
  const outsideDarkness = (paint: () => void, shadows: readonly (readonly Pt[])[] = [], c: CanvasRenderingContext2D = covCtx) => {
    c.save();
    for (const outline of darkness) clipOutside(c, () => traceArea(c, outline));
    for (const shadow of shadows) clipOutside(c, () => traceShadow(c, shadow));
    paint();
    c.restore();
  };
  // A token always knows where it stands: its own square is dim even with no
  // darkvision and no light, so it can see and drag itself, in darkness too.
  const drawOwnSquares = () => {
    covCtx.fillStyle = `rgba(255, 255, 255, ${DIM})`;
    for (const token of state.myTokens) {
      const { x: cx, y: cy } = tokenCentre(token, viewportFrame(viewport));
      const selfPx = (Math.max(token.size.width, token.size.height) / 2) * viewport.gridSize;
      covCtx.beginPath();
      covCtx.arc(cx, cy, selfPx, 0, Math.PI * 2);
      covCtx.fill();
    }
  };

  // Viewers with a sense beyond plain darkvision (blindsight, truesight, darkvision that ignores magical
  // darkness) are drawn as one union of what each of their senses reaches, so overlapping senses of one
  // creature stay dim and do not add up to bright. The offscreen fog canvas is the scratch: it is cleared
  // before the fog is built on it below.
  // Whose senses: the list sight was worked out for, a token without vision left out.
  const seers = sightTokens(state.myTokens, () => true);
  const senseOf = (i: number) => sensesOf(seers[i], viewport.gridSize);
  const special = (i: number) => {
    const s = senseOf(i);
    return (s.blindsightPx ?? 0) > 0 || (s.truesightPx ?? 0) > 0 || s.ignoresDark === true;
  };
  const drawSpecialSenses = (i: number) => {
    const s = senseOf(i);
    const sight = state.tokenSight[i];
    const eyes = sight && sight.poly.points.length >= 3 ? sight : null;
    // Line of sight within a radius: what a bounded raycast reaches.
    const within = (c: CanvasRenderingContext2D, radiusPx: number) => {
      if (!eyes || radiusPx <= 0) return;
      c.save();
      c.beginPath();
      c.arc(eyes.cx, eyes.cy, radiusPx, 0, Math.PI * 2);
      c.clip();
      fillPoly(c, eyes.poly);
      c.restore();
    };
    offCtx.clearRect(x, y, w, h);
    offCtx.fillStyle = 'rgba(255, 255, 255, 1)';
    // Darkvision: not into or past magical darkness, unless it ignores it.
    clearOfFog(i, offCtx, () => {
      if (s.ignoresDark) within(offCtx, s.darkvisionPx);
      else if (eyes && s.darkvisionPx > 0) outsideDarkness(() => within(offCtx, s.darkvisionPx), darkness.map((outline) => darknessShadow({ x: eyes.cx, y: eyes.cy }, outline, farPx)), offCtx);
      // Truesight: in the dark and in magical darkness, within line of sight, but not through fog.
      within(offCtx, s.truesightPx ?? 0);
    });
    // Blindsight: through walls, a plain disc.
    if (eyes && (s.blindsightPx ?? 0) > 0) {
      offCtx.beginPath();
      offCtx.arc(eyes.cx, eyes.cy, s.blindsightPx ?? 0, 0, Math.PI * 2);
      offCtx.fill();
    }
    covCtx.save();
    covCtx.globalAlpha = DIM;
    covCtx.drawImage(offscreen, x, y, w, h);
    covCtx.restore();
  };

  if (state.globalIllumination) {
    // Everything in line of sight is as good as lit, magical darkness aside.
    outsideDarkness(() => {
      covCtx.fillStyle = `rgba(255, 255, 255, ${BRIGHT})`;
      for (const [i, { poly }] of state.tokenSight.entries()) {
        if (poly.points.length >= 3) {
          clearOfFog(i, covCtx, () => {
            fillPoly(covCtx, poly);
          });
        }
      }
    });
    if (darkness.length > 0 || (state.fog ?? []).length > 0) drawOwnSquares();
    for (let i = 0; i < seers.length; i++) if (special(i)) drawSpecialSenses(i);
  } else {
    // Darkvision shows the dark as dim, out to its reach, but not into or
    // past magical darkness: each viewer leaves out its shadow of it.
    for (const [i, { poly, cx, cy }] of state.tokenVision.entries()) {
      if (special(i)) {
        drawSpecialSenses(i);
        continue;
      }
      if (poly.points.length < 3) continue;
      clearOfFog(i, covCtx, () => outsideDarkness(() => {
        covCtx.fillStyle = `rgba(255, 255, 255, ${DIM})`;
        fillPoly(covCtx, poly);
      }, darkness.map((outline) => darknessShadow({ x: cx, y: cy }, outline, farPx))));
    }
    drawOwnSquares();
  }

  // ...then the light the viewer can see, added on top, but not in darkness.
  outsideDarkness(() => covCtx.drawImage(lightLayer, x, y, w, h));
  covCtx.globalCompositeOperation = 'source-over';
  return coverage;
}

/**
 * What is in sight now is not memory: the darkness, taken this many times.
 * Dim ground is half dark, so four leave 6% of it, visually nothing.
 */
const OUT_OF_SIGHT_PASSES = 4;

/** Fill four-cornered shapes, eight numbers each. */
function fillQuads(ctx: CanvasRenderingContext2D, walls: MemoryPicture['upToWalls']): void {
  ctx.beginPath();
  for (const quads of walls) {
    for (let i = 0; i < quads.length; i += 8) {
      ctx.moveTo(quads[i], quads[i + 1]);
      for (let k = i + 2; k < i + 8; k += 2) ctx.lineTo(quads[k], quads[k + 1]);
      ctx.closePath();
    }
  }
  ctx.fill();
}

/**
 * The map-space composite, in map pixels through each canvas's scale: on the
 * light canvas the darkness with a soft edge, on the lighting canvas the same
 * with the remembered ground out of sight cut from it. The coverage is kept as
 * it is, hard-edged, for whoever reads what was seen.
 *
 * The edge of what is lit is softened inwards only: where that is above its own
 * blurred copy, eight times the difference is laid over the darkness. At the
 * edge of sight that makes full dark, it runs out over the blur's width, and no
 * point is ever lighter than the coverage alone leaves it. The copy is of the
 * coverage with every wall further back than the blur reaches: sight that ends
 * at a wall ends on it, and a shape's own edge runs into the wall in one line.
 * This is worked out on canvases of half the size: WebKit has no canvas filter,
 * and drawing from a canvas just drawn on copies it whole there.
 */
function drawComposite(given: LightingDrawState, viewport: Viewport, size: Size, part: Part = wholeMap(viewport)): void {
  const { width, height } = size;
  const state = {
    ...given,
    tokenSight: given.tokenSight.map(withoutThinShadows),
    tokenVision: given.tokenVision.map(withoutThinShadows),
    lightVision: given.lightVision.map(withoutThinShadows),
  };
  const coverage = drawCoverage(state, viewport, size, part);
  const offscreen = state.lightingCanvas.current!;
  const lightLayer = state.lightCanvas.current!;
  const offCtx = offscreen.getContext('2d')!;
  const lightCtx = lightLayer.getContext('2d')!;
  const half: [number, number] = [Math.ceil(width / 2), Math.ceil(height / 2)];
  const reach = 2 * EDGE_BLUR_SQUARES * viewport.gridSize;
  const seers = sightTokens(state.myTokens, () => true);
  const wide = drawCoverage({
    ...state,
    tokenSight: state.tokenSight.map((source) => withWallsBack(source, reach, 0)),
    tokenVision: state.tokenVision.map((source, i) => withWallsBack(source, reach, sensesOf(seers[i], viewport.gridSize).darkvisionPx)),
    lightVision: state.lightVision.map((source, i) => withWallsBack(source, reach, state.enabledLights[i].dimRadius * viewport.gridSize)),
    // Dim is lit here, so the bright zone inside it would add nothing.
    enabledLights: state.enabledLights.map((light) => (light.dimRadius >= light.brightRadius ? { ...light, brightRadius: 0 } : light)),
    lightingCanvas: state.blurCanvas,
    coverageCanvas: state.wideCanvas,
    lightCanvas: state.edgeCanvas,
  }, viewport, { width: half[0], height: half[1] }, part);
  const edge = ensureCanvas(state.edgeCanvas, ...half);
  const blur = ensureCanvas(state.blurCanvas, ...half);
  const edgeCtx = edge.getContext('2d')!;
  const blurCtx = blur.getContext('2d')!;

  edgeCtx.setTransform(1, 0, 0, 1, 0, 0);
  blurCtx.setTransform(1, 0, 0, 1, 0, 0);

  // ── What is lit, blurred ───────────────────────────────────────
  // By way of the darkness, so that what lies past the map counts as lit. Dim ground
  // counts in full: a step from bright to dim would come out darker than the dim side.
  edgeCtx.globalCompositeOperation = 'copy';
  edgeCtx.drawImage(wide, 0, 0);
  edgeCtx.globalCompositeOperation = 'lighter';
  edgeCtx.drawImage(wide, 0, 0);
  edgeCtx.globalCompositeOperation = 'source-out';
  edgeCtx.fillStyle = '#000';
  edgeCtx.fillRect(0, 0, ...half);
  blurCtx.globalCompositeOperation = 'copy';
  blurCtx.globalAlpha = 1 / BLUR_COPIES;
  for (let i = 0; i < BLUR_COPIES; i++) {
    // A spiral, so no two copies share an edge whichever way it runs.
    const off = (reach * Math.sqrt((i + 0.5) / BLUR_COPIES) * half[0]) / part.w;
    blurCtx.drawImage(edge, off * Math.cos(i * 2.4), off * Math.sin(i * 2.4));
    blurCtx.globalCompositeOperation = 'lighter';
  }
  blurCtx.globalAlpha = 1;
  blurCtx.globalCompositeOperation = 'source-out';
  blurCtx.fillStyle = '#000';
  blurCtx.fillRect(0, 0, ...half);

  // ── What the edge adds: what is lit less its blur ───────────────
  edgeCtx.globalCompositeOperation = 'lighter';
  edgeCtx.drawImage(blur, 0, 0);
  // Where a light fades out by itself the difference is this small: that stays as it is.
  edgeCtx.fillStyle = 'rgba(0, 0, 0, 0.06)';
  edgeCtx.fillRect(0, 0, ...half);
  edgeCtx.globalCompositeOperation = 'source-out';
  edgeCtx.fillStyle = '#000';
  edgeCtx.fillRect(0, 0, ...half);
  // Eight times, spread over the eight pixels around: the pixels an edge only half
  // covers stayed as a light line otherwise.
  blurCtx.globalCompositeOperation = 'copy';
  for (const [dx, dy] of [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]]) {
    blurCtx.drawImage(edge, dx, dy);
    blurCtx.globalCompositeOperation = 'lighter';
  }

  // ── The darkness with its soft edge ─────────────────────────────
  lightCtx.setTransform(1, 0, 0, 1, 0, 0);
  lightCtx.globalCompositeOperation = 'source-over';
  lightCtx.fillStyle = '#000';
  lightCtx.fillRect(0, 0, width, height);
  lightCtx.globalCompositeOperation = 'destination-out';
  lightCtx.drawImage(coverage, 0, 0);
  lightCtx.globalCompositeOperation = 'lighter';
  lightCtx.drawImage(blur, 0, 0, width, height);
  lightCtx.globalCompositeOperation = 'source-in';
  lightCtx.fillStyle = 'rgba(15, 12, 25, 1)';
  lightCtx.fillRect(0, 0, width, height);
  lightCtx.globalCompositeOperation = 'source-over';

  // ── ...and with the remembered ground out of sight cut from it ──
  // Only out of sight: ground in sight is remembered too, and taking all of
  // it out of the darkness left dim light as clear as bright.
  offCtx.setTransform(1, 0, 0, 1, 0, 0);
  offCtx.globalCompositeOperation = 'copy';
  if (state.explored) {
    const { corners, upToWalls, behindWalls } = state.explored;
    // Smoothed first and steepened after that, the outline comes out as short as the live edge
    // without a step of the raster in it: twice what the picture lacks, and what that leaves.
    // On this one canvas throughout: blank, it or the picture, no remembered ground shows.
    const { w: mapWidthPx, h: mapHeightPx } = mapSizePx(viewport);
    const [wide, high] = [(half[0] / part.w) * mapWidthPx, (half[1] / part.h) * mapHeightPx];
    const [partW, partH] = [wide / (corners.width - 1), high / (corners.height - 1)];
    edgeCtx.globalCompositeOperation = 'copy';
    edgeCtx.drawImage(corners, -partW / 2 - (part.x * half[0]) / part.w, -partH / 2 - (part.y * half[1]) / part.h, wide + partW, high + partH);
    edgeCtx.fillStyle = '#000';
    edgeCtx.globalCompositeOperation = 'source-out';
    edgeCtx.fillRect(0, 0, ...half);
    edgeCtx.globalCompositeOperation = 'lighter';
    edgeCtx.drawImage(edge, 0, 0);
    edgeCtx.globalCompositeOperation = 'source-out';
    edgeCtx.fillRect(0, 0, ...half);
    offCtx.drawImage(edge, 0, 0, width, height);
    offCtx.setTransform(width / part.w, 0, 0, height / part.h, 0, 0);
    offCtx.translate(-part.x, -part.y);
    offCtx.globalCompositeOperation = 'source-over';
    fillQuads(offCtx, upToWalls);
    offCtx.globalCompositeOperation = 'destination-out';
    fillQuads(offCtx, behindWalls);
    offCtx.setTransform(1, 0, 0, 1, 0, 0);
    offCtx.globalCompositeOperation = 'destination-in';
    for (let i = 0; i < OUT_OF_SIGHT_PASSES; i++) offCtx.drawImage(lightLayer, 0, 0);
    offCtx.globalCompositeOperation = 'source-out';
  }
  offCtx.drawImage(lightLayer, 0, 0);
  offCtx.globalCompositeOperation = 'source-over';
  if (!state.explored) return;
  // The remembered ground is masked with those same four (drawRemembered): once by itself, and what that gives once more.
  lightCtx.globalCompositeOperation = 'destination-in';
  for (let i = 1; i < OUT_OF_SIGHT_PASSES; i *= 2) lightCtx.drawImage(lightLayer, 0, 0);
  lightCtx.globalCompositeOperation = 'source-over';
}

/**
 * The kept composite with lights in another place: only around where they were
 * and are now, for a token with a light that is dragged. Exactly what the whole
 * would be, so nothing changes when that is drawn next. False, and nothing done,
 * where that is most of the map.
 */
function drawMoved(state: LightingDrawState, viewport: Viewport, size: Size, last: LightingComposite, next: LightingComposite): boolean {
  const { w: mapWidthPx, h: mapHeightPx } = mapSizePx(viewport);
  const [scaleX, scaleY] = [size.width / mapWidthPx, size.height / mapHeightPx];
  const reach = 2 * EDGE_BLUR_SQUARES * viewport.gridSize;
  const others = next.polygons.length - next.lights.length / 4;
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < next.lights.length; i += 4) {
    const at = others + i / 4;
    if (last.polygons[at] === next.polygons[at] && [0, 1, 2, 3].every((k) => last.lights[i + k] === next.lights[i + k])) continue;
    for (const { lights } of [last, next]) {
      // As far as it shines, the wedges beside its shadows (withWallsBack) and the blur.
      const r = Math.max(lights[i + 2], lights[i + 3]) * viewport.gridSize + 8 * reach;
      minX = Math.min(minX, lights[i] - r);
      minY = Math.min(minY, lights[i + 1] - r);
      maxX = Math.max(maxX, lights[i] + r);
      maxY = Math.max(maxY, lights[i + 1] + r);
    }
  }
  const [left, right] = [Math.max(0, Math.floor(minX * scaleX)), Math.min(size.width, Math.ceil(maxX * scaleX))];
  const [top, bottom] = [Math.max(0, Math.floor(minY * scaleY)), Math.min(size.height, Math.ceil(maxY * scaleY))];
  // What lies outside a window counts as lit there, so its rim is not used, but at the map's own edge.
  const rim = Math.ceil(reach * Math.max(scaleX, scaleY)) + 8;
  const view = { width: Math.min(WINDOW, size.width), height: Math.min(WINDOW, size.height) };
  const step = WINDOW - 2 * rim - 2;
  if (step < WINDOW / 2 || (right - left) * (bottom - top) * 1.5 > size.width * size.height) return false;
  for (let y = top; y < bottom; y += step) {
    for (let x = left; x < right; x += step) {
      // On an even pixel, as the canvases of half the size have it, and never past the map.
      const fromX = Math.max(0, Math.min((x - rim) & ~1, size.width - view.width));
      const fromY = Math.max(0, Math.min((y - rim) & ~1, size.height - view.height));
      drawComposite({ ...state, ...moving }, viewport, view, { x: fromX / scaleX, y: fromY / scaleY, w: view.width / scaleX, h: view.height / scaleY });
      const [w, h] = [Math.min(step, right - x), Math.min(step, bottom - y)];
      for (const key of ['lightingCanvas', 'coverageCanvas', 'lightCanvas'] as const) {
        const ctx = state[key].current!.getContext('2d')!;
        const from = moving[key].current!;
        redrawBox(ctx, [x, y, w, h], true, () => ctx.drawImage(from, x - fromX, y - fromY, w, h, x, y, w, h));
        if (key !== 'coverageCanvas') markCanvas(from.getContext('2d')!);
      }
    }
  }
  const [halfW, halfH] = [Math.ceil(size.width / 2), Math.ceil(size.height / 2)];
  for (const [i, quarter] of (last.quarters ?? []).entries()) {
    if (!quarter) continue;
    const corner = { left: (i % 2) * halfW, top: (i >> 1) * halfH };
    const box = { x: Math.max(left, corner.left), y: Math.max(top, corner.top), w: 0, h: 0 };
    box.w = Math.min(right, corner.left + halfW) - box.x;
    box.h = Math.min(bottom, corner.top + halfH) - box.y;
    if (box.w > 0 && box.h > 0) paintGrey(quarter.canvas.getContext('2d')!, state, quarter.ground, { ...viewport, zoom: quarter.zoom }, size, box, corner, true);
  }
  return true;
}

export interface LightIconsDrawState {
  lights: readonly LightSource[];
  selectedLightId: string | null;
  lightMode: LightToolMode;
  /** False in a player preview, which draws nothing here. */
  isGM: boolean;
}

/**
 * The markers the GM selects and moves lights by. They are a GM tool, so they
 * are drawn in the GM's own view only. A player preview leaves them out: at a
 * table watching one projected screen, a marker would show where every light
 * on the map is, lit or not, which is exactly what the darkness is hiding.
 */
export function drawLightIcons(
  ctx: CanvasRenderingContext2D,
  state: LightIconsDrawState,
  viewport: Viewport
): void {
  if (!state.isGM) return;
  ctx.save();
  for (const light of state.lights) {
    const isSelected = state.selectedLightId === light.id;

    // Bright + dim radius circles when in select mode or selected
    if (isSelected || state.lightMode === 'light-select') {
      // Each radius a light line on a dark hem, so it reads on dark and light maps alike.
      const ring = (feet: number, colour: string, dash: number[]) => {
        ctx.setLineDash(dash.map((v) => v / viewport.zoom));
        ctx.beginPath();
        ctx.arc(light.x, light.y, feet * viewport.gridSize, 0, Math.PI * 2);
        for (const [width, style] of [[3.5, 'rgba(0, 0, 0, 0.55)'], [1.5, colour]] as const) {
          ctx.lineWidth = width / viewport.zoom;
          ctx.strokeStyle = style;
          ctx.stroke();
        }
      };
      // Dim radius (outer, dashed), bright radius (inner, solid)
      ring(light.dimRadius, light.enabled ? light.color + 'aa' : 'rgba(160, 160, 160, 0.6)', [6, 4]);
      ring(light.brightRadius, light.enabled ? light.color + 'e6' : 'rgba(160, 160, 160, 0.8)', []);
    }

    // Light icon circle
    const iconR = 8 / viewport.zoom;
    ctx.beginPath();
    ctx.arc(light.x, light.y, iconR, 0, Math.PI * 2);
    ctx.fillStyle = light.enabled ? light.color : '#666666';
    ctx.globalAlpha = light.enabled ? 0.85 : 0.5;
    ctx.fill();
    ctx.strokeStyle = isSelected ? '#ffffff' : 'rgba(0,0,0,0.6)';
    ctx.lineWidth = (isSelected ? 2 : 1) / viewport.zoom;
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Small "disabled" X indicator
    if (!light.enabled) {
      const xLen = 4 / viewport.zoom;
      ctx.beginPath();
      ctx.moveTo(light.x - xLen, light.y - xLen);
      ctx.lineTo(light.x + xLen, light.y + xLen);
      ctx.moveTo(light.x + xLen, light.y - xLen);
      ctx.lineTo(light.x - xLen, light.y + xLen);
      ctx.strokeStyle = 'rgba(255,100,100,0.8)';
      ctx.lineWidth = 1.5 / viewport.zoom;
      ctx.stroke();
    }
  }
  ctx.restore();
}
