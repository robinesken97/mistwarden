// Added for Mistwarden on 2026-12-20.
/** Where Move would put the tapped area: its own outline, drawn at the landing square (map/layers/drawAreas.ts). */
import { describe, it, expect, vi } from 'vitest';
import { drawAreaMoveTarget } from '../layers/drawAreas';
import type { MapArea } from '@/types/areas';
import type { AreaFrame } from '../aoeGeometry';
import type { Viewport } from '../layers/types';

describe('drawAreaMoveTarget', () => {
  it('traces the area\'s circle at the landing point, dashed, and leaves the context as it found it', () => {
    const ctx = { save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(), stroke: vi.fn(), setLineDash: vi.fn(), lineWidth: 0, fillStyle: '', strokeStyle: '' };
    const area = { shape: 'sphere', sizeFt: 20, anchorX: 500, anchorY: 300, angle: 0, widthFt: null, exact: false, element: 'fire' } as unknown as MapArea;
    const frame = { gridSize: 50, width: 20, height: 20, feetPerSquare: 5, coneRule: 'width-equals-distance' } as unknown as AreaFrame;
    drawAreaMoveTarget(ctx as unknown as CanvasRenderingContext2D, { area, to: { x: 425, y: 625 }, frame }, { zoom: 0.5 } as unknown as Viewport);
    expect(ctx.arc).toHaveBeenCalledTimes(1);
    const [x, y, r] = ctx.arc.mock.calls[0];
    expect([x, y]).toEqual([425, 625]);
    expect(r).toBe(200);
    expect(ctx.stroke).toHaveBeenCalled();
    expect(ctx.setLineDash).toHaveBeenCalledWith([16, 10]);
    expect(ctx.restore).toHaveBeenCalledTimes(ctx.save.mock.calls.length);
  });

  it('a turnEnd area (Flaming Sphere) lands as its sphere in the middle of the square, with its 3 x 3 reach quiet and solid', () => {
    const ctx = { save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), arc: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), closePath: vi.fn(), fill: vi.fn(), stroke: vi.fn(), setLineDash: vi.fn(), lineWidth: 0, fillStyle: '', strokeStyle: '', globalAlpha: 1 };
    const area = { shape: 'sphere', sizeFt: 5, anchorX: 500, anchorY: 300, angle: 0, widthFt: null, exact: true, element: 'fire', damageWhen: 'turnEnd' } as unknown as MapArea;
    const frame = { gridSize: 50, width: 20, height: 20, feetPerSquare: 5, coneRule: 'width-equals-distance' } as unknown as AreaFrame;
    // Dropped on a grid line, aimed at a point off the middle: it still lands in the middle of the square the point is in.
    drawAreaMoveTarget(ctx as unknown as CanvasRenderingContext2D, { area, to: { x: 400, y: 600 }, frame }, { zoom: 1 } as unknown as Viewport);
    expect(ctx.arc.mock.calls[0]).toEqual([425, 625, 25, 0, Math.PI * 2]);
    expect(ctx.moveTo).toHaveBeenCalledWith(350, 550);
    expect(ctx.lineTo.mock.calls.map(([x, y]) => [x, y])).toEqual([[500, 550], [500, 700], [350, 700]]);
    // The reach is solid (the move target's dash is the sphere's alone).
    expect(ctx.setLineDash).toHaveBeenCalledTimes(1);
  });
});
