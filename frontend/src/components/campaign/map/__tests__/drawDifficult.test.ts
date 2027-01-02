// Added for Mistwarden on 2027-01-02.
/** Painted difficult terrain on a hex map: a hex is clipped and edged by its six corners, one off the map is left out. */
import { describe, expect, it, vi } from 'vitest';
import { drawBrushSquare, drawDifficult } from '../layers/drawDifficult';
import type { Viewport } from '../layers/types';

const viewport = { zoom: 1, gridSize: 50, gridType: 'hexPointy', gridOffsetX: 0, gridOffsetY: 0, mapWidth: 10, mapHeight: 10 } as unknown as Viewport;
const canvas = () => {
  const calls = { closePath: vi.fn(), clip: vi.fn(), strokeRect: vi.fn(), rect: vi.fn() };
  const ctx = new Proxy(calls as Record<string, unknown>, { get: (t, k: string) => t[k] ?? (() => undefined), set: () => true });
  return { calls, ctx: ctx as unknown as CanvasRenderingContext2D };
};

describe('difficult terrain on hexes', () => {
  it('draws each hex on the map by its corners', () => {
    const { calls, ctx } = canvas();
    drawDifficult(ctx, [{ x: 3, y: 3 }, { x: 99, y: 3 }], viewport);
    expect([calls.clip.mock.calls.length, calls.closePath.mock.calls.length, calls.rect.mock.calls.length]).toEqual([1, 2, 0]);
  });

  it('outlines the hex under the brush', () => {
    const { calls, ctx } = canvas();
    drawBrushSquare(ctx, { x: 3, y: 3 }, viewport);
    expect([calls.closePath.mock.calls.length, calls.strokeRect.mock.calls.length]).toEqual([1, 0]);
  });
});
