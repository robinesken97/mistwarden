// Added for Mistwarden on 2026-12-20.
/** Where Move would put the tapped area: its own outline, drawn at the landing square (map/layers/drawAreas.ts). */
import { describe, it, expect, vi } from 'vitest';
import { drawAreaMoveTarget } from '../layers/drawAreas';
import { drawAoEOverlay } from '../layers/drawOverlays';
import type { MapArea } from '@/types/areas';
import type { AreaFrame } from '../aoeGeometry';
import type { Viewport } from '../layers/types';

describe('drawAreaMoveTarget', () => {
  it('traces the area\'s circle at the landing point, dashed, and leaves the context as it found it', () => {
    const ctx = { save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), clip: vi.fn(), fill: vi.fn(), stroke: vi.fn(), setLineDash: vi.fn(), lineWidth: 0, fillStyle: '', strokeStyle: '' };
    const area = { shape: 'sphere', sizeFt: 20, anchorX: 500, anchorY: 300, angle: 0, widthFt: null, exact: false, element: 'fire' } as unknown as MapArea;
    const frame = { gridSize: 50, width: 20, height: 20, feetPerSquare: 5, coneRule: 'width-equals-distance' } as unknown as AreaFrame;
    drawAreaMoveTarget(ctx as unknown as CanvasRenderingContext2D, { area, to: { x: 425, y: 625 }, frame }, { zoom: 0.5 } as unknown as Viewport);
    // Its own circle, however often it is stroked: no second shape.
    expect(new Set(ctx.arc.mock.calls.map(String)).size).toBe(1);
    const [x, y, r] = ctx.arc.mock.calls[0];
    expect([x, y]).toEqual([425, 625]);
    expect(r).toBe(200);
    expect(ctx.stroke).toHaveBeenCalled();
    expect(ctx.setLineDash).toHaveBeenCalledWith([16, 10]);
    expect(ctx.restore).toHaveBeenCalledTimes(ctx.save.mock.calls.length);
  });

  it('a turnEnd area (Flaming Sphere) lands as its sphere in the middle of the square, and no 3 x 3 square of its own: that is the switch\'s (squares that are hit)', () => {
    const ctx = { save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(), clip: vi.fn(), fill: vi.fn(), stroke: vi.fn(), setLineDash: vi.fn(), lineWidth: 0, fillStyle: '', strokeStyle: '', globalAlpha: 1 };
    const area = { shape: 'sphere', sizeFt: 5, anchorX: 500, anchorY: 300, angle: 0, widthFt: null, exact: true, element: 'fire', damageWhen: 'turnEnd' } as unknown as MapArea;
    const frame = { gridSize: 50, width: 20, height: 20, feetPerSquare: 5, coneRule: 'width-equals-distance' } as unknown as AreaFrame;
    // Dropped on a grid line, aimed at a point off the middle: it still lands in the middle of the square the point is in.
    drawAreaMoveTarget(ctx as unknown as CanvasRenderingContext2D, { area, to: { x: 400, y: 600 }, frame }, { zoom: 1 } as unknown as Viewport);
    expect(ctx.arc.mock.calls[0]).toEqual([425, 625, 25, 0, Math.PI * 2]);
    // Switch off: the sphere alone, no square round the 3 x 3 squares its dice meet.
    expect(ctx.moveTo).not.toHaveBeenCalled();
    expect(ctx.lineTo).not.toHaveBeenCalled();
    // Switch on: those squares, lit as the others are, one outline on the grid lines.
    drawAreaMoveTarget(ctx as unknown as CanvasRenderingContext2D, { area, to: { x: 400, y: 600 }, frame, hits: true }, { zoom: 1 } as unknown as Viewport);
    const corners = [ctx.moveTo.mock.calls[0], ...ctx.lineTo.mock.calls].map(([x, y]) => `${x},${y}`).sort();
    expect(corners).toEqual(['350,550', '350,700', '500,550', '500,700']);
  });
});

describe('drawAoEOverlay for a turnEnd area (the placing preview)', () => {
  /** A context that takes any call; the calls to read are in `.mock.calls`. */
  const anyCtx = () => {
    const store: Record<string, unknown> = {};
    return new Proxy(store, {
      get: (t, k: string) => (k in t ? t[k] : (t[k] = k === 'measureText' ? vi.fn(() => ({ width: 40, actualBoundingBoxAscent: 8 })) : vi.fn())),
      set: (t, k: string, v) => { t[k] = v; return true; },
    }) as unknown as Record<string, { mock: { calls: number[][] } }>;
  };
  const viewport = { zoom: 1, panOffset: { x: 0, y: 0 }, gridSize: 50, mapWidth: 20, mapHeight: 20, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 } as unknown as Viewport;
  const state = (over: Record<string, unknown>) => ({
    config: { shape: 'sphere', sizeFt: 5 }, anchor: null, hoverMapPx: { x: 417, y: 612 }, aimMapPx: null, hoverExact: true,
    feetPerSquare: 5, coneRule: 'width-equals-distance', ...over,
  }) as unknown as Parameters<typeof drawAoEOverlay>[1];

  it('stands in the middle of the square under a free (Alt) hover, half a square across, with no square of its own', () => {
    const ctx = anyCtx();
    drawAoEOverlay(ctx as unknown as CanvasRenderingContext2D, state({ turnEnd: true }), viewport);
    expect(ctx.arc.mock.calls[0]).toEqual([425, 625, 25, 0, Math.PI * 2]);
    expect(ctx.lineTo.mock.calls).toHaveLength(0);
  });

  it('lights the 3 x 3 squares its dice meet, on the grid lines, when the switch is on', () => {
    const ctx = anyCtx();
    drawAoEOverlay(ctx as unknown as CanvasRenderingContext2D, state({ turnEnd: true, hits: {} }), viewport);
    const corners = [ctx.moveTo.mock.calls[0], ...ctx.lineTo.mock.calls].map(([x, y]) => `${x},${y}`).sort();
    expect(corners).toEqual(['350,550', '350,700', '500,550', '500,700']);
  });

  it('is the old circle about the hover point for any other area', () => {
    const ctx = anyCtx();
    drawAoEOverlay(ctx as unknown as CanvasRenderingContext2D, state({}), viewport);
    expect(ctx.arc.mock.calls[0]).toEqual([417, 612, 50, 0, Math.PI * 2]);
  });
});
