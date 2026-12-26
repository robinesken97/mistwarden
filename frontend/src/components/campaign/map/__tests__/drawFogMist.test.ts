// Added for Mistwarden on 2026-11-27.
/**
 * The mist never thins a player's fog: every hidden cell is filled opaque
 * before any mist is laid on it, and revealed cells get none of that fill.
 */

import { describe, it, expect, vi } from 'vitest';
import { clipOutFog, drawFog, mistTileBoost, punchOutFog } from '../layers/drawFog';
import type { Viewport } from '../layers/types';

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

describe('the mist over a player’s fog', () => {
  it.each([[0], [null], [undefined]])('fills every hidden cell opaque first (mistTime %s)', (mistTime) => {
    const { ctx, fills } = recordingContext();
    drawFog(ctx, { isGM: false, fogState: null, revealedCells: new Set([0, 4]), revealOpacity: new Map(), mistTime }, viewport);
    // Six cells, two revealed: one opaque fill of the four hidden ones comes first.
    expect(fills[0]).toEqual({ style: 'rgba(15, 12, 25, 1)', alpha: 1, rects: 4 });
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
