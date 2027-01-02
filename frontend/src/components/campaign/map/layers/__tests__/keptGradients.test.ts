/** Gradients are kept with the canvas they were made for; what is filled with them is what fresh ones would fill. */

import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import type { LightSource, WallSegment } from '@/types/walls';
import type { Token } from '@/types';
import { recordingContext } from '@/test/recordingCanvas';
import { createVisionCache } from '../../vision';
import { drawDynamicLighting } from '../drawLights';
import { keptRadialGradient } from '../keptGradient';
import type { Viewport } from '../types';

/** Every fill, and the gradient it was made in: all its numbers and colours. */
let fills: string[] = [];
let made = 0;
beforeEach(() => {
  const contexts = new WeakMap<HTMLCanvasElement, CanvasRenderingContext2D>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    let ctx = contexts.get(this);
    if (!ctx) {
      const base = recordingContext(this).ctx as unknown as Record<string, unknown>;
      ctx = new Proxy(base, {
        get: (target, name: string) => {
          if (name === 'createRadialGradient') return (...from: number[]) => { made += 1; const stops: unknown[] = []; return { from, stops, addColorStop: (...stop: unknown[]) => { stops.push(stop); } }; };
          if (name === 'fill') return () => { const style = target.fillStyle as { from?: number[] } | string; fills.push(JSON.stringify(style)); };
          return target[name];
        },
        set: (target, name: string, value) => { target[name] = value; return true; },
      }) as unknown as CanvasRenderingContext2D;
      contexts.set(this, ctx);
    }
    return ctx;
  } as never);
});
afterEach(() => vi.restoreAllMocks());

interface Scene { tokens: Token[]; lights: LightSource[]; walls: WallSegment[]; squares: number }
const light = (id: string, x: number, y: number, over: Partial<LightSource> = {}): LightSource => ({ id, x, y, brightRadius: 2, dimRadius: 5, color: '#aabbdd', enabled: true, ...over });
const viewer = (x: number) => ({ id: 'a', position: { x, y: 4 }, size: { width: 1, height: 1 }, metadata: {}, conditions: [] }) as unknown as Token;
const start: Scene = { tokens: [viewer(4)], lights: [light('l1', 300, 700), light('l2', 500, 800, { dimRadius: 7 })], walls: [{ id: 'w', x1: 400, y1: 100, x2: 400, y2: 650, type: 'wall' }], squares: 20 };
const first = (s: Scene, over: Partial<LightSource>): Scene => ({ ...s, lights: s.lights.map((l, i) => (i === 0 ? { ...l, ...over } : l)) });

/** The canvases of a page, which stay from one drawing to the next. */
function page() {
  const holder = () => ({ current: null as HTMLCanvasElement | null });
  const holders = { lightingCanvas: holder(), coverageCanvas: holder(), lightCanvas: holder(), edgeCanvas: holder(), blurCanvas: holder(), wideCanvas: holder(), greyCanvas: holder() };
  const main = document.createElement('canvas');
  main.width = 400; main.height = 400;
  return (scene: Scene): { fills: string[]; made: number } => {
    const view: Viewport = { zoom: 1, panOffset: { x: 0, y: 0 }, gridSize: 50, mapWidth: scene.squares, mapHeight: scene.squares };
    const lit = scene.lights.filter((l) => l.enabled);
    fills = []; made = 0;
    drawDynamicLighting(main.getContext('2d')!, {
      ...holders, compositeCache: { current: null }, ...createVisionCache().compute(scene.tokens, lit, scene.walls, view, { globalIllumination: false }),
      myTokens: scene.tokens, enabledLights: lit, globalIllumination: false, explored: null, ground: () => undefined,
    }, view);
    return { fills, made };
  };
}

describe('the gradients of the lighting', () => {
  it.each<[string, (s: Scene) => Scene]>([
    ['a step of the viewer', (s) => ({ ...s, tokens: [viewer(5)] })],
    ['a light moved', (s) => first(s, { x: 340 })],
    ['a light recoloured', (s) => first(s, { color: '#ddbbaa' })],
    ['a light brighter', (s) => first(s, { brightRadius: 3 })],
    ['a light further', (s) => first(s, { dimRadius: 8 })],
    ['a light off', (s) => first(s, { enabled: false })],
    ['another map', () => ({ ...start, squares: 30, lights: [light('l1', 300, 700, { brightRadius: 1 })] })],
  ])('%s: the same fills as with none kept', (_, change) => {
    const kept = page();
    kept(start);
    const next = kept(change(start));
    const fresh = page()(change(start));
    expect(fresh.fills.some((f) => f.includes('from'))).toBe(true);
    expect(next.fills).toEqual(fresh.fills);
    expect(kept(start).fills).toEqual(page()(start).fills);
  });

  it('are made for what changed alone', () => {
    const kept = page();
    expect(kept(start).made).toBeGreaterThan(8);
    expect(kept(start).made).toBe(0);
    // A step: the glow round the viewer's own token.
    expect(kept({ ...start, tokens: [viewer(5)] }).made).toBe(1);
  });

  it('are bounded for each canvas', () => {
    const ctx = document.createElement('canvas').getContext('2d')!;
    const at = (x: number) => keptRadialGradient(ctx, x, 0, 0, 10, [[0, '#fff']]);
    const one = at(0);
    expect(at(0)).toBe(one);
    for (let x = 1; x < 2000; x++) at(x);
    expect(at(0)).not.toBe(one);
    expect(JSON.stringify(at(0))).toBe(JSON.stringify(one));
  });
});
