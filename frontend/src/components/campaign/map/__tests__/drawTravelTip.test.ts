// Added for Mistwarden on 2027-01-02.
import { beforeEach, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ tip: vi.fn() }));
vi.mock('../mapTip', async (original) => ({ ...(await original<object>()), drawMapTip: h.tip }));

import { drawTravel, drawTravelTip, moonAt, nightMarks, nightWords } from '../layers/drawTravel';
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

it('puts what the way has come to off the way, whichever way it comes from', () => {
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]] as const) {
    const come = Array.from({ length: 6 }, (_, i) => ({ x: 10 - dx * (5 - i), y: 10 - dy * (5 - i) }));
    drawTravelTip(ctx, { trail: [], route: come, tip: '4 miles' }, viewport);
    const [, , x, y] = h.tip.mock.lastCall as [unknown, unknown, number, number];
    for (const c of come) {
      const p = { x: c.x * 50 + 25, y: 1000 - c.y * 50 - 25 };
      expect(Math.abs(p.x - x) < 60 && Math.abs(p.y - y) < 14).toBe(false);
    }
  }
});

it('marks a night on the trail, beside a place they slept at, and says its date when pointed at', () => {
  const frame = { width: 20, height: 20, gridSize: 50, gridType: 'square', gridOffsetX: 0, gridOffsetY: 0 } as const;
  const inn = { position: { x: 3, y: 3 }, size: { width: 2 } };
  const [open, slept] = nightMarks([{ x: 9, y: 9, day: 70 }, { x: 3, y: 3 }], [inn, { ...inn, party: true, position: { x: 9, y: 9 } }], frame);
  expect(moonAt(open!, 2)).toEqual({ x: open!.x, y: open!.y, r: 5 });
  const moon = moonAt(slept!, 1);
  expect(Math.hypot(moon.x - slept!.x, moon.y - slept!.y)).toBeCloseTo(50 + 10);
  expect(nightWords(undefined)).toBe('Night');
  expect(nightWords(70)).toMatch(/^Night of \d+ [A-Z][a-z]{2}$/);
  drawTravelTip(ctx, { trail: [], night: open }, viewport);
  expect(h.tip.mock.lastCall![1]).toBe(nightWords(70));
});
