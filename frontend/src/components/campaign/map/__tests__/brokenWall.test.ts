// Added for Mistwarden on 2027-01-02.
/** A broken door or wall piece is drawn unlike an open door (layers/drawWalls.ts): with a cross, without the arc of a door that swings. */

import { expect, it, vi } from 'vitest';
import type { WallSegment } from '@/types/walls';
import { drawWallSegment } from '../layers/drawWalls';

const drawn = (seg: WallSegment) => {
  const ctx = { setLineDash: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), arc: vi.fn(), fill: vi.fn(), strokeStyle: '', fillStyle: '', lineWidth: 0 };
  drawWallSegment(ctx as unknown as CanvasRenderingContext2D, seg, 1, '#ffffff');
  return { arcs: ctx.arc.mock.calls.length, lines: ctx.lineTo.mock.calls.length };
};

it('is told apart from an open door', () => {
  const open: WallSegment = { id: 'd', x1: 0, y1: 0, x2: 50, y2: 0, type: 'door-open' };
  expect(drawn(open)).toEqual({ arcs: 1, lines: 1 });
  expect(drawn({ ...open, broken: true })).toEqual({ arcs: 0, lines: 4 });
});
