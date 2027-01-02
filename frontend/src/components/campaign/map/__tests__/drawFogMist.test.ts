// Added for Mistwarden on 2026-11-27.
/**
 * The mist never thins a player's fog: every hidden cell is filled opaque
 * before any mist is laid on it, and revealed cells get none of that fill.
 */

import { describe, it, expect, vi } from 'vitest';
import { clipOutFog, drawFog, mistTileBoost, punchOutFog } from '../layers/drawFog';
import type { Viewport } from '../layers/types';
import { cellCentre } from '@/utils/tokenCentre';
import { fogHexes, tokenFogCell } from '@/utils/tokenFog';
import { recordingContext as recorded } from '@/test/recordingCanvas';

function recordingContext() {
  const rects: Array<[number, number, number, number]> = [];
  const fills: Array<{ style: unknown; alpha: number; rects: number }> = [];
  const ctx = {
    save: vi.fn(), restore: vi.fn(),
    beginPath: vi.fn(() => { rects.length = 0; }),
    rect: vi.fn((x: number, y: number, w: number, h: number) => { rects.push([x, y, w, h]); }),
    fill: vi.fn(() => { fills.push({ style: ctx.fillStyle, alpha: ctx.globalAlpha, rects: rects.length }); }),
    fillRect: vi.fn(),
    createPattern: vi.fn(() => null),
    fillStyle: '' as unknown, globalAlpha: 1, shadowBlur: 0, shadowColor: '',
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, fills };
}

const viewport = { gridSize: 10, mapWidth: 3, mapHeight: 2, zoom: 1 } as unknown as Viewport;

describe('the fog of a hex map', () => {
  const frame = { gridType: 'hexPointy', gridSize: 10, width: 6, height: 5, gridOffsetX: 3, gridOffsetY: 2 } as const;

  it('gives every hex to the square of the token that stands on it, and each only once', () => {
    const hexes = fogHexes(frame);
    for (let x = -3; x < 9; x++) for (let y = -3; y < 9; y++) {
      const at = cellCentre({ x, y }, frame);
      if (at.x < 0 || at.y < 0 || at.x > 60 || at.y > 50) continue;
      const cell = tokenFogCell({ position: { x, y }, size: { width: 1, height: 1 } }, frame);
      expect(hexes.flatMap((of, i) => (of.some((h) => Math.hypot(h.x - at.x, h.y - at.y) < 0.01) ? [i] : []))).toEqual([cell]);
    }
  });

  it('is drawn in hexes, without squares or rounded corners', () => {
    const { ctx, calls } = recorded(document.createElement('canvas'));
    punchOutFog(ctx as never, new Set([0, 1]), undefined, { ...viewport, mapWidth: 6, mapHeight: 5, gridType: 'hexPointy', gridOffsetX: 3, gridOffsetY: 2 } as Viewport);
    const hidden = fogHexes(frame).slice(2).flat().length;
    expect(calls.filter((c) => c.method === 'moveTo')).toHaveLength(hidden);
    expect(calls.filter((c) => c.method === 'lineTo')).toHaveLength(hidden * 5);
    expect(calls.filter((c) => c.method === 'rect')).toHaveLength(0);
  });
});

describe('the mist over a player’s fog', () => {
  it.each([[0], [null], [undefined]])('fills every hidden cell opaque first (mistTime %s)', (mistTime) => {
    const { ctx, fills } = recordingContext();
    drawFog(ctx, { isGM: false, fogState: null, revealedCells: new Set([0, 4]), revealOpacity: new Map(), mistTime }, viewport);
    // Six cells, two revealed: one opaque fill of the four hidden ones comes first.
    expect(fills[0]).toEqual({ style: 'rgba(15, 12, 25, 1)', alpha: 1, rects: 4 });
  });

  it('draws the soft edge small and lays only that under the opaque fill', async () => {
    const drawn = new Map<unknown, ReturnType<typeof recorded>>();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      if (!drawn.has(this)) drawn.set(this, recorded(this));
      return drawn.get(this)!.ctx as never;
    });
    // The mist's tile is made once, and the tests above found no canvas to make it on.
    vi.resetModules();
    const fog = await import('../layers/drawFog');
    const screen = Object.assign(document.createElement('canvas'), { width: 804, height: 600 });
    const ctx = screen.getContext('2d')!;
    // Two screen pixels a map pixel, the map 100 pixels in from the left.
    ctx.getTransform = () => ({ a: 2, d: 2, e: 100, f: 0 }) as DOMMatrix;
    fog.drawFog(ctx, { isGM: false, fogState: null, revealedCells: new Set([0, 4]), revealOpacity: new Map(), mistTime: 0 }, { ...viewport, gridSize: 50, zoom: 2 });
    vi.restoreAllMocks();

    const calls = drawn.get(screen)!.calls;
    const laid = calls.findIndex((c) => c.method === 'drawImage');
    const [shadow, ...where] = calls[laid].args as [HTMLCanvasElement, ...number[]];
    const small = drawn.get(shadow)!;
    // 60 pixels of blur: a quarter of the size, and 15 of blur there.
    expect([shadow.width, shadow.height, small.ctx.shadowBlur]).toEqual([201, 150, 15]);
    expect(where).toEqual([0, 0, 804, 600]);
    // The map ends at 400 of the screen's pixels: the shape itself lies off the small canvas, blur and all.
    expect(small.ctx.shadowOffsetX).toBeGreaterThanOrEqual(400 / 4 + 2 * 15);
    expect(small.calls.filter((c) => c.method === 'setTransform').pop()!.args[4]).toBe(100 / 4 - small.ctx.shadowOffsetX);
    // Then the four hidden cells themselves, at the screen's own pixels.
    expect(calls.slice(laid).filter((c) => c.method === 'rect')).toHaveLength(4);
    expect(calls.findIndex((c) => c.method === 'fill')).toBeGreaterThan(laid);
  });
});

// Safari copies the tile, a megabyte, for every pattern made of it, and the mist drifts ten times a second.
describe('the mist drifting', () => {
  it('makes one pattern for a canvas and only moves it', async () => {
    const moved: Array<{ a: number; e: number; f: number }> = [];
    const made: CanvasImageSource[] = [];
    let matrices = 0;
    vi.stubGlobal('DOMMatrix', class { a = 1; b = 0; c = 0; d = 1; e = 0; f = 0; constructor() { matrices += 1; } });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
      const rec = recorded(this);
      rec.ctx.createPattern = ((image: CanvasImageSource) => { made.push(image); return { setTransform: (m: { a: number; e: number; f: number }) => { moved.push({ a: m.a, e: m.e, f: m.f }); } }; }) as never;
      return rec.ctx as never;
    });
    vi.resetModules();
    const fog = await import('../layers/drawFog');
    const ctx = Object.assign(document.createElement('canvas'), { width: 100, height: 100 }).getContext('2d')!;
    const at = (on: CanvasRenderingContext2D, mistTime: number) => fog.drawFog(on, { isGM: false, fogState: null, revealedCells: new Set([0]), revealOpacity: new Map(), mistTime }, viewport);
    for (const time of [1000, 1100, 1200]) at(ctx, time);
    expect(made).toHaveLength(1);
    // Two layers a frame, each further on than in the frame before.
    expect(moved).toHaveLength(6);
    expect(matrices).toBe(1);
    // At zoom 1: the first layer drifts 12 and 4 map pixels a second, the other, 1.7 times as large, back 7 and down 9.
    expect(moved[0]).toEqual({ a: 1, e: 12, f: 4 });
    expect(moved[1]).toEqual({ a: 1.7, e: -7, f: 9 });
    expect(moved[2]).not.toEqual(moved[0]);
    expect(moved[4]).not.toEqual(moved[2]);
    // Another canvas has its own.
    at(Object.assign(document.createElement('canvas'), { width: 100, height: 100 }).getContext('2d')!, 1000);
    expect(made).toHaveLength(2);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
});

// The mist tile is 512 map px; zoomed far out its repeats lined up into a grid.
describe('the mist tile on screen', () => {
  it.each([[0.14], [0.39], [0.6]])('never covers fewer than 400 CSS px at zoom %s', (zoom) => {
    expect(512 * zoom * mistTileBoost(zoom)).toBeCloseTo(400);
  });

  it.each([[0.8], [1], [3]])('keeps its map size at zoom %s', (zoom) => {
    expect(mistTileBoost(zoom)).toBe(1);
  });
});

describe('punchOutFog', () => {
  const viewport = { zoom: 1, panOffset: { x: 0, y: 0 }, gridSize: 50, mapWidth: 2, mapHeight: 1 } as never;

  it('rubs out the hidden squares only, and leaves the context as it found it', () => {
    const done: unknown[] = [];
    const ctx = {
      globalCompositeOperation: 'source-over',
      save: () => done.push('save'), restore: () => done.push('restore'), beginPath: () => done.push('begin'),
      rect: (x: number, y: number, w: number, h: number) => done.push([x, y, w, h]),
      fill() { done.push(`fill ${this.globalCompositeOperation}`); },
    };
    punchOutFog(ctx as unknown as CanvasRenderingContext2D, new Set([0]), undefined, viewport);
    expect(done).toEqual(['save', 'begin', [50, 0, 50, 50], 'fill destination-out', 'restore']);
  });
});

describe('clipOutFog', () => {
  const viewport = { zoom: 1, gridSize: 50, mapWidth: 4, mapHeight: 3, panOffset: { x: 0, y: 0 } } as Viewport;

  it('cuts every hidden cell, and no revealed or exempt one, out of what is drawn after it', () => {
    const rect = vi.fn();
    const clip = vi.fn();
    clipOutFog({ beginPath: vi.fn(), rect, clip } as unknown as CanvasRenderingContext2D, new Set([0, 1]), new Set([2]), viewport);

    // The rectangle round everything, then the 9 cells of the 12 that stay hidden.
    expect(rect.mock.calls).toHaveLength(10);
    expect(clip).toHaveBeenCalledWith('evenodd');
  });

  it('cuts the fog\'s rounded corner out of a clear cell as well', () => {
    const moveTo = vi.fn();
    clipOutFog({ beginPath: vi.fn(), rect: vi.fn(), moveTo, lineTo: vi.fn(), closePath: vi.fn(), clip: vi.fn() } as unknown as CanvasRenderingContext2D, new Set([0]), undefined, viewport);
    // Cell 0 is clear with fog below and to its right: one triangle in that corner.
    expect(moveTo.mock.calls).toEqual([[50, 50]]);
  });

  it('takes only the cells round a box it is given', () => {
    const rect = vi.fn();
    clipOutFog({ beginPath: vi.fn(), rect, clip: vi.fn() } as unknown as CanvasRenderingContext2D, new Set(), undefined, viewport, { minX: 10, minY: 10, maxX: 40, maxY: 40 });
    // The rectangle round everything, then the box's own cell and its neighbours, not all twelve.
    expect(rect.mock.calls).toHaveLength(5);
  });

  it('clips nothing where there is no fog', () => {
    const clip = vi.fn();
    clipOutFog({ clip } as unknown as CanvasRenderingContext2D, null, undefined, viewport);
    expect(clip).not.toHaveBeenCalled();
  });
});
