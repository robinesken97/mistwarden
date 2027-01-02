// ============================================
// Flickering fire light. Only the warm glow moves: which ground is lit, bright
// or dim, and who sees it stay as they are, and the map is not drawn again.
// Each flickering glow is painted once on a small canvas of its own, clipped
// like the still glows, and CSS animates it (index.css `.map-flames`).
// ============================================

import type { LightSource } from '@/types/walls';
import { releaseCanvas } from '../paint/blankPicture';

/** Warm amber, candlelight, firelight: red over green over blue, far enough apart that daylight and white are not. */
const isFireColour = (hex: string): boolean => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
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
    const glow = ctx.createRadialGradient(light.x, light.y, inner, light.x, light.y, outer);
    for (const [at, alpha] of stops) glow.addColorStop(at, `rgba(${rgb}, ${+(alpha * strength).toFixed(3)})`);
    ctx.fillStyle = glow;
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

// shortcut: one animated canvas per fire light (headless WebKit: 52 at 59 fps, 196 piled up at 53); cap or group them
// if a map full of torches stutters on an iPad.
/** What each flame canvas was painted from. */
const painted = new WeakMap<Element, readonly unknown[]>();

/** A flame's own pace, from its light's id, so that no two move together. */
function pace(id: string): { duration: number; delay: number } {
  let hash = 0;
  for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return { duration: 1.9 + (hash % 8) / 10, delay: -(hash % 2300) / 1000 };
}

/**
 * Make the flame canvases in `layer` those of `flames`, painting one again only
 * when its light, its reach or `seen` (what `clip` is made from, compared by identity) changed.
 */
export function placeFlames(
  layer: HTMLElement,
  flames: readonly Flame[],
  gridSize = 0,
  clip: (ctx: CanvasRenderingContext2D) => void = () => {},
  seen: readonly unknown[] = [],
): void {
  const left = new Map(Array.from(layer.children as HTMLCollectionOf<HTMLCanvasElement>, (c) => [c.dataset.light!, c]));
  for (const { light, reach } of flames) {
    const r = Math.max(light.brightRadius, light.dimRadius) * gridSize;
    if (r <= 0) continue;
    let flame = left.get(light.id);
    left.delete(light.id);
    if (!flame) {
      flame = document.createElement('canvas');
      flame.dataset.light = light.id;
      const { duration, delay } = pace(light.id);
      flame.style.animationDuration = `${duration}s`;
      flame.style.animationDelay = `${delay}s`;
      layer.appendChild(flame);
    }
    const from = [light.x, light.y, light.brightRadius, light.dimRadius, light.color, gridSize, reach, ...seen];
    const last = painted.get(flame);
    if (last?.length === from.length && from.every((value, i) => value === last[i])) continue;
    const side = Math.min(FLAME_PIXELS, Math.ceil(2 * r));
    // Only a new size sizes it: that drops the canvas's pixels for new ones, which Safari keeps until it collects them, and a
    // token's step paints every flame again.
    const sized = flame.width === side && flame.height === side;
    if (!sized) {
      flame.width = side;
      flame.height = side;
    }
    Object.assign(flame.style, { left: `${light.x - r}px`, top: `${light.y - r}px`, width: `${2 * r}px`, height: `${2 * r}px` });
    const ctx = flame.getContext('2d');
    if (!ctx) continue;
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
    painted.set(flame, from);
  }
  for (const flame of left.values()) {
    releaseCanvas(flame);
    flame.remove();
  }
}

/** Lay the flames, placed in map pixels, over the map as the view has it. */
export function moveFlames(layer: HTMLElement, { zoom, pan }: { zoom: number; pan: { x: number; y: number } }): void {
  const transform = `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`;
  if (layer.style.transform !== transform) layer.style.transform = transform;
}
