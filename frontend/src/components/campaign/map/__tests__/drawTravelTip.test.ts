// Added for Mistwarden on 2027-01-02.
import { beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ tip: vi.fn() }));
vi.mock('../mapTip', async (original) => ({ ...(await original<object>()), drawMapTip: h.tip }));

import { drawTravel, drawTravelTip } from '../layers/drawTravel';
import type { Viewport } from '../layers/types';

const viewport = { zoom: 1, gridSize: 50, mapWidth: 20, mapHeight: 20, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 } as unknown as Viewport;
const ctx = new Proxy({} as Record<string, unknown>, { get: (t, k: string) => t[k] ?? (k === 'measureText' ? () => ({ width: 120 }) : () => {}), set: (t, k: string, v) => { t[k] = v; return true; } }) as unknown as CanvasRenderingContext2D;
const route = [{ x: 4, y: 5 }, { x: 5, y: 5 }];
const tipAt = (...plates: Array<{ x: number; y: number; w: number; h: number }>) => {
  drawTravelTip(ctx, { trail: [], route, tip: '4 miles, 1 h 20 min' }, viewport, plates);
  const [, , x, y] = h.tip.mock.lastCall as [unknown, unknown, number, number];
  return { x, y };
};

beforeEach(() => { h.tip.mockClear(); });

it('lifts what the way has come to over every name it would lie on', () => {
  const free = tipAt();
  const low = { x: free.x - 40, y: free.y - 5, w: 80, h: 20 };
  const clear = tipAt(low);
  expect(clear.x).toBe(free.x);
  expect(clear.y).toBeLessThan(low.y - 4);
  // Lifted into a second name, it goes over that one too. One far to the side moves nothing.
  const high = { ...low, y: clear.y - 10 };
  expect(tipAt(high, low).y).toBeLessThan(high.y - 4);
  expect(tipAt({ ...low, x: free.x + 300 })).toEqual(free);
});

it('draws no line over a leg the party was moved by hand', () => {
  const begun: number[] = [];
  const pen = new Proxy({} as Record<string, unknown>, { get: (t, k: string) => t[k] ?? (k === 'moveTo' ? (x: number) => begun.push(x) : () => {}), set: (t, k: string, v) => { t[k] = v; return true; } }) as unknown as CanvasRenderingContext2D;
  const walk = (...xs: number[]) => { begun.length = 0; drawTravel(pen, { trail: xs.map((x) => ({ x, y: 5 })) }, viewport); return begun; };
  expect(walk(1, 2, 3, 4)).toEqual([75]);
  expect(walk(1, 2, 3, 9, 10)).toEqual([75, 475]);
  // Moved by hand and moved on: the one cell in between begins nothing.
  expect(walk(1, 2, 9, 14, 15)).toEqual([75, 725]);
});
