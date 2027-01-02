// ============================================
// Flickering fire light. Only the warm glow moves: which ground is lit, bright
// or dim, and who sees it stay as they are, and the map is not drawn again.
// Each flickering glow is painted once on a small canvas of its own, clipped
// like the still glows. Those stay off the page: one canvas, as large as the
// view, draws all that are in sight at each frame. On the page each would be a
// layer of its own on the graphics card, some 870 MB for 76 flames in Safari.
// ============================================

import type { LightSource } from '@/types/walls';
import { releaseCanvas } from '../paint/blankPicture';
import { keptRadialGradient } from './keptGradient';

/** Warm amber, candlelight, firelight: red over green over blue, far enough apart that daylight and white are not. */
const isFireColour = (hex: string): boolean => {
  const rgb = parseInt(hex.slice(1, 7), 16);
  const r = rgb >> 16;
  const g = (rgb >> 8) & 255;
  const b = rgb & 255;
  return r > g && g > b && r - b >= 80;
};

/** Whether a light's glow flickers: its own setting, else by its colour. */
export const flickers = (light: Pick<LightSource, 'color' | 'flicker'>): boolean => light.flicker ?? isFireColour(light.color);

/** A light's warm glow, in map pixels: bright inner zone and dim outer one. Drawn with 'lighter'. */
export function paintGlow(ctx: CanvasRenderingContext2D, light: LightSource, gridSize: number, strength = 1): void {
  const brightPx = light.brightRadius * gridSize;
  const dimPx = light.dimRadius * gridSize;
  const rgb = [1, 3, 5].map((i) => parseInt(light.color.slice(i, i + 2), 16)).join(', ');
  const disc = (inner: number, outer: number, stops: ReadonlyArray<readonly [number, number]>) => {
    ctx.fillStyle = keptRadialGradient(ctx, light.x, light.y, inner, outer, stops.map(([at, alpha]) => [at, `rgba(${rgb}, ${+(alpha * strength).toFixed(3)})`] as const));
    ctx.beginPath();
    ctx.arc(light.x, light.y, outer, 0, Math.PI * 2);
    ctx.fill();
  };
  if (brightPx > 0) disc(0, brightPx, [[0, 0.12], [0.7, 0.06], [1, 0]]);
  if (dimPx > brightPx) disc(brightPx * 0.8, dimPx, [[0, 0.05], [1, 0]]);
}

/** The animation's opacity averages about 0.74: this much stronger, a flame averages what a still glow shows. */
const FLAME_STRENGTH = 1.35;
/** The longest side of a glow's canvas: a gradient scales up without showing it. */
const FLAME_PIXELS = 256;

/** A light that flickers, and where the light itself reaches: its glow is not animated past a wall. */
export interface Flame {
  light: LightSource;
  reach?: ReadonlyArray<{ x: number; y: number }>;
}

/** How a flame burns over one turn: when, how bright, and how large. Between two of them it eases in and out. */
const BURN: ReadonlyArray<readonly [at: number, opacity: number, scale: number]> = [
  [0, 0.72, 1], [0.11, 0.9, 1.02], [0.19, 0.6, 0.985], [0.34, 0.85, 1.01], [0.47, 0.55, 0.975],
  [0.58, 1, 1.025], [0.71, 0.65, 0.99], [0.86, 0.8, 1.012], [1, 0.72, 1],
];
/** The largest of them: how far a flame reaches past its own circle. */
const MAX_SCALE = 1.025;

/** Smooth in and out between two moments of BURN: a cosine, within 0.02 of CSS's ease-in-out. */
const eased = (x: number): number => (1 - Math.cos(Math.PI * x)) / 2;

/** A flame's brightness and size at a part of its turn, 0 to 1, written into `into`: 76 of them in a frame make no garbage. */
export function burnAt(turn: number, into: { opacity: number; scale: number }): void {
  let next = 1;
  while (next < BURN.length - 1 && BURN[next][0] < turn) next += 1;
  const from = BURN[next - 1];
  const to = BURN[next];
  const x = eased((turn - from[0]) / (to[0] - from[0]));
  into.opacity = from[1] + (to[1] - from[1]) * x;
  into.scale = from[2] + (to[2] - from[2]) * x;
}
const burning = { opacity: 1, scale: 1 };

interface View { zoom: number; pan: { x: number; y: number } }
/** A glow as it was painted: its picture, where it lies in map pixels, its pace, and what it was painted from. */
interface Painted { picture: HTMLCanvasElement; x: number; y: number; r: number; duration: number; ahead: number; from: readonly unknown[];
  /** Paints the picture, where that is still to do: a flame out of sight is painted only once it comes into it. */
  paint: (() => void) | null }
interface Layer {
  flames: Map<string, Painted>;
  /**
   * Canvases of flames gone out of sight, for the next that come into it: a token's step takes some away and brings others, and
   * Safari keeps the pixels of a canvas that is dropped until it collects it. No more than were ever in use at once.
   */
  spare: HTMLCanvasElement[];
  /** The same in a row, for the frames. */
  row: readonly Painted[];
  /** What draws them all, in the page while there are any. */
  canvas: HTMLCanvasElement | null;
  view: { readonly current: View };
  size: { width: number; height: number };
  /** The view they were last drawn at. */
  drawnAt: View | null;
  /** Whether the canvas has any on it. */
  shows: boolean;
  frame: number;
}
const layers = new WeakMap<HTMLElement, Layer>();

function layerOf(element: HTMLElement): Layer {
  let layer = layers.get(element);
  if (!layer) layers.set(element, layer = { flames: new Map(), spare: [], row: [], canvas: null, view: { current: { zoom: 1, pan: { x: 0, y: 0 } } }, size: { width: 0, height: 0 }, drawnAt: null, shows: false, frame: 0 });
  return layer;
}

/** Pixels of the shared canvas to a CSS pixel: a glow has no edge that shows it, and this fills a quarter of them in every frame. */
const SHARPNESS = 0.5;

/** Draw the flames the view shows, as they burn now. */
function drawFlames(layer: Layer, now: number): void {
  const { canvas, size: { width, height } } = layer;
  const view = layer.view.current;
  const ctx = canvas?.getContext('2d');
  if (!canvas || !ctx) return;
  const w = Math.ceil(width * SHARPNESS);
  const h = Math.ceil(height * SHARPNESS);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
    canvas.style.width = `${w / SHARPNESS}px`;
    canvas.style.height = `${h / SHARPNESS}px`;
  }
  layer.drawnAt = view;
  ctx.setTransform(SHARPNESS, 0, 0, SHARPNESS, 0, 0);
  if (layer.shows) ctx.clearRect(0, 0, w / SHARPNESS, h / SHARPNESS);
  layer.shows = false;
  const { zoom, pan } = view;
  for (let i = 0; i < layer.row.length; i++) {
    const flame = layer.row[i];
    const cx = flame.x * zoom + pan.x;
    const cy = flame.y * zoom + pan.y;
    const reach = flame.r * zoom;
    const most = reach * MAX_SCALE;
    if (cx + most <= 0 || cy + most <= 0 || cx - most >= width || cy - most >= height) continue;
    if (flame.paint) {
      flame.paint();
      flame.paint = null;
    }
    burnAt(((now / 1000 + flame.ahead) / flame.duration) % 1, burning);
    const half = reach * burning.scale;
    layer.shows = true;
    ctx.globalAlpha = burning.opacity;
    ctx.drawImage(flame.picture, cx - half, cy - half, 2 * half, 2 * half);
  }
}

/** A canvas for a flame that comes into sight, of the size it needs where one is to spare. */
function spareOf(layer: Layer, side: number): HTMLCanvasElement {
  const at = layer.spare.findIndex((canvas) => canvas.width === side);
  if (at >= 0) return layer.spare.splice(at, 1)[0];
  const other = layer.spare.pop();
  if (other) return other;
  const canvas = document.createElement('canvas');
  releaseCanvas(canvas);
  return canvas;
}

function paintPicture(picture: HTMLCanvasElement, light: LightSource, reach: Flame['reach'], r: number, gridSize: number, clip: (ctx: CanvasRenderingContext2D) => void): void {
  const side = Math.min(FLAME_PIXELS, Math.ceil(2 * r));
  // Only a new size sizes it: that drops the canvas's pixels for new ones, which Safari keeps until it collects them, and a
  // token's step paints every flame in sight again.
  const sized = picture.width === side && picture.height === side;
  if (!sized) {
    // Pixels for the new size once: with the width alone changed there would be some for that too.
    picture.width = 0;
    picture.height = side;
    picture.width = side;
  }
  const ctx = picture.getContext('2d');
  if (!ctx) return;
  ctx.save();
  if (sized) ctx.clearRect(0, 0, side, side);
  const scale = side / (2 * r);
  ctx.setTransform(scale, 0, 0, scale, -scale * (light.x - r), -scale * (light.y - r));
  clip(ctx);
  if (reach && reach.length >= 3) {
    ctx.beginPath();
    for (const point of reach) ctx.lineTo(point.x, point.y);
    ctx.closePath();
    ctx.clip();
  }
  ctx.globalCompositeOperation = 'lighter';
  paintGlow(ctx, light, gridSize, FLAME_STRENGTH);
  ctx.restore();
}

/** Let go of the canvas and of every picture, and draw no more. */
function putOut(layer: Layer): void {
  cancelAnimationFrame(layer.frame);
  layer.frame = 0;
  for (const { picture } of layer.flames.values()) releaseCanvas(picture);
  layer.flames.clear();
  layer.row = [];
  layer.spare.splice(0).forEach(releaseCanvas);
  if (layer.canvas) {
    layer.canvas.remove();
    releaseCanvas(layer.canvas);
    layer.canvas = null;
  }
}

/**
 * Draw them from frame to frame. Every second frame does: a turn takes two seconds, and where the processor draws, the other
 * half of its time is the page's. A view that moves has them drawn in each of its frames (moveFlames).
 */
function burn(element: HTMLElement, layer: Layer, rest = false): void {
  layer.frame = requestAnimationFrame((now) => {
    // Gone from the page: the map closed, or the layer is made anew elsewhere in it.
    if (!element.isConnected) {
      putOut(layer);
      return;
    }
    if (!rest || layer.drawnAt !== layer.view.current) drawFlames(layer, now);
    burn(element, layer, !rest);
  });
}

/** A flame's own pace, from its light's id, so that no two move together: seconds a turn takes, and how many it is ahead. */
function pace(id: string): { duration: number; ahead: number } {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return { duration: 1.9 + (hash % 8) / 10, ahead: (hash % 2300) / 1000 };
}

/** Whether the layer has just these flames, each painted from what it is now. */
function isPlaced(layer: Layer, flames: readonly Flame[], gridSize: number, seen: readonly unknown[], radius: (flame: Flame) => number): boolean {
  let count = 0;
  for (let i = 0; i < flames.length; i++) {
    const flame = flames[i];
    if (radius(flame) <= 0) continue;
    count += 1;
    const from = layer.flames.get(flame.light.id)?.from;
    const { light, reach } = flame;
    if (!from || from.length !== 7 + seen.length || from[0] !== light.x || from[1] !== light.y || from[2] !== light.brightRadius || from[3] !== light.dimRadius
      || from[4] !== light.color || from[5] !== gridSize || from[6] !== reach) return false;
    for (let k = 0; k < seen.length; k++) if (from[7 + k] !== seen[k]) return false;
  }
  return count === layer.flames.size;
}

/**
 * Make the flames in `element` those of `flames`, painting one again only
 * when its light, its reach or `seen` (what `clip` is made from, compared by identity) changed.
 */
export function placeFlames(
  element: HTMLElement,
  flames: readonly Flame[],
  gridSize = 0,
  clip: (ctx: CanvasRenderingContext2D) => void = () => {},
  seen: readonly unknown[] = [],
): void {
  const layer = layerOf(element);
  const radius = ({ light }: Flame) => Math.max(light.brightRadius, light.dimRadius) * gridSize;
  // Nothing changed, as at each redraw of the mist, ten a second: nothing to make.
  if (layer.canvas && isPlaced(layer, flames, gridSize, seen, radius)) return;
  // Those that go first: what comes takes their canvases.
  const staying = new Set(flames.filter((flame) => radius(flame) > 0).map(({ light }) => light.id));
  for (const [id, flame] of layer.flames) {
    if (staying.has(id)) continue;
    layer.spare.push(flame.picture);
    layer.flames.delete(id);
  }
  for (const flame of flames) {
    const { light, reach } = flame;
    const r = radius(flame);
    if (r <= 0) continue;
    const last = layer.flames.get(light.id);
    const from = [light.x, light.y, light.brightRadius, light.dimRadius, light.color, gridSize, reach, ...seen];
    if (last?.from.length === from.length && from.every((value, i) => value === last.from[i])) continue;
    const picture = last?.picture ?? spareOf(layer, Math.min(FLAME_PIXELS, Math.ceil(2 * r)));
    const paint = () => paintPicture(picture, light, reach, r, gridSize, clip);
    layer.flames.set(light.id, { picture, x: light.x, y: light.y, r, ...pace(light.id), from, paint });
  }
  layer.row = [...layer.flames.values()];
  if (layer.flames.size === 0) {
    putOut(layer);
    return;
  }
  if (!layer.canvas) {
    layer.canvas = document.createElement('canvas');
    element.appendChild(layer.canvas);
  }
  // With the map drawn in this same frame, not one behind it.
  drawFlames(layer, performance.now());
  if (!layer.frame) burn(element, layer);
}

/** The flames follow `view`, read anew at each frame, over the part of the page the map shows in. A view that moved has them drawn with it. */
export function moveFlames(element: HTMLElement, view: { readonly current: View }, size: { width: number; height: number }): void {
  const layer = layerOf(element);
  const [width, height] = [Math.round(size.width), Math.round(size.height)];
  const same = layer.drawnAt === view.current && layer.size.width === width && layer.size.height === height;
  Object.assign(layer, { view, size: { width, height } });
  if (!same) drawFlames(layer, performance.now());
}
