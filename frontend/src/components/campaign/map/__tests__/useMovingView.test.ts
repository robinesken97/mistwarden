/**
 * A moving map shifts its drawn canvases and draws them again only when it
 * must: what each frame marks, and where each canvas lies. jsdom draws and
 * lays out nothing, so the frames are called by hand and the canvases' own
 * style is read.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { MAX_BACKING_PIXELS } from '../layerCanvas';
import type { MapLayer } from '../useRenderLoop';
import { canvasMargin, canvasMemory, canvasShift, marginLeft, useMovingView, type MapView } from '../useMovingView';

const view = (x: number, y = 0, zoom = 1): MapView => ({ zoom, pan: { x, y } });

const desktop = { canvases: 5, touch: false };
const MB = 2 ** 20;

describe('the margin', () => {
  it('is a quarter of the box on each side, in whole canvas pixels', () => {
    expect(canvasMargin({ width: 800, height: 600 }, 2, desktop)).toEqual({ x: 200, y: 150 });
    expect(canvasMargin({ width: 402, height: 700 }, 3, desktop).x * 3 % 1).toBe(0);
  });

  it.each([[2560, 1440, 1.5], [1512, 855, 3], [2560, 1440, 2]])('keeps a canvas for %i by %i at ratio %f within its pixels', (width, height, dpr) => {
    const { x, y } = canvasMargin({ width, height }, dpr, desktop);
    expect((width + 2 * x) * (height + 2 * y) * dpr * dpr).toBeLessThanOrEqual(MAX_BACKING_PIXELS);
    expect(x).toBeGreaterThan(0);
  });

  it('is none where the box alone fills a canvas, or has no size', () => {
    expect(canvasMargin({ width: 5000, height: 4000 }, 1, desktop)).toEqual({ x: 0, y: 0 });
    expect(canvasMargin({ width: 0, height: 0 }, 1, desktop)).toEqual({ x: 0, y: 0 });
  });
});

describe('what the canvases hold together', () => {
  // On a touch screen at most 1.3 times the seven canvases without a margin there were before.
  it.each([
    ['iPhone', 402, 700, 3, true, 93],
    ['iPad, 13 inch', 1024, 1366, 2, true, 200],
    ['iPad, 11 inch', 1180, 820, 2, true, 135],
    ['MacBook', 1512, 855, 2, false, 270],
    ['2560 by 1440', 2560, 1440, 1, false, 200],
    ['4K at 1.5', 2560, 1440, 1.5, false, 384],
  ])('%s: %i by %i at ratio %f stays within its budget with every canvas in use', (_name, width, height, dpr, touch, most) => {
    for (const canvases of [4, 5, 6]) {
      expect(canvasMemory({ width, height }, dpr, { canvases, touch })).toBeLessThanOrEqual(most * MB);
      expect(canvasMargin({ width, height }, dpr, { canvases, touch }).x).toBeGreaterThan(width / 12);
    }
  });

  it('is that of the boxes alone where the browser had no room', () => {
    expect(canvasMargin({ width: 1024, height: 1366 }, 2, { canvases: Infinity, touch: true })).toEqual({ x: 0, y: 0 });
  });
});

describe('where a drawn canvas lies', () => {
  const margin = { x: 200, y: 150 };

  it('keeps each map point under its place on screen while the zoom changes', () => {
    const drawn = view(40, 30, 1), live = view(-60, 10, 1.1);
    const { x, y, scale } = canvasShift(live, drawn, margin, 2);
    // Map point (100, 100): on the canvas at its drawn view, then moved with the canvas.
    expect(-margin.x + x + scale * (100 * 1 + 40 + margin.x)).toBeCloseTo(100 * 1.1 - 60);
    expect(-margin.y + y + scale * (100 * 1 + 30 + margin.y)).toBeCloseTo(100 * 1.1 + 10);
  });

  it('shifts by whole screen pixels', () => {
    expect(canvasShift(view(10.3), view(0), margin, 2)).toEqual({ x: 10.5, y: 0, scale: 1 });
  });

  it('has its margin left on the side with the least, and under none once a strip is bare', () => {
    const size = { width: 800, height: 600 };
    const left = (live: MapView, drawn = view(0)) => marginLeft(live, drawn, size, margin, 1);
    expect(left(view(0))).toBe(1);
    expect(left(view(50))).toBeCloseTo(0.75);
    expect(left(view(-50))).toBeCloseTo(0.75);
    expect(left(view(201))).toBeLessThan(0);
    expect(left(view(-201))).toBeLessThan(0);
    // Zoomed out about the corner, the far side runs short.
    expect(left(view(0, 0, 0.5))).toBeLessThan(0);
    // Without a margin, any move bares something.
    expect(marginLeft(view(1), view(0), size, { x: 0, y: 0 }, 1)).toBeLessThan(0);
  });
});

describe('a frame', () => {
  const size = { width: 800, height: 600 };
  const canvas = () => ({ current: document.createElement('canvas') });
  let canvases: Record<MapLayer, { current: HTMLCanvasElement }>;
  const controls = { viewRef: { current: view(0) }, movingRef: { current: false }, commitMove: vi.fn() };
  const anchoredRef = { current: false };
  let frame: (...dirty: MapLayer[]) => string;

  /** One frame of the render loop: the layers it drew, and "+" when it asks for another. */
  beforeEach(() => {
    canvases = { terrain: canvas(), tokens: canvas(), overlay: canvas() };
    controls.viewRef.current = view(0);
    controls.movingRef.current = false;
    controls.commitMove.mockClear();
    anchoredRef.current = false;
    const { result } = renderHook(() => useMovingView({ canvases, size, dpr: 1, budget: desktop, controls, anchoredRef, markDirty: () => undefined }));
    frame = (...marked) => {
      const dirty = { terrain: marked.includes('terrain'), tokens: marked.includes('tokens'), overlay: marked.includes('overlay') };
      const more = result.current.beforeDraw(dirty);
      const drawn = (['terrain', 'tokens', 'overlay'] as const).filter((layer) => dirty[layer]);
      drawn.forEach(result.current.willDraw);
      return drawn.join(' ') + (more ? ' +' : '');
    };
    frame();
  });
  const move = (to: MapView) => { controls.viewRef.current = to; controls.movingRef.current = true; };
  const shifts = () => Object.values(canvases).map((c) => c.current.style.transform);

  it('that only moves the map draws nothing and renders nothing', () => {
    move(view(40, 10));
    expect(frame()).toBe('');
    expect(shifts()).toEqual(Array(3).fill('translate(40px, 10px) scale(1)'));
    expect(controls.commitMove).not.toHaveBeenCalled();
  });

  it('draws one canvas after the other once half the margin is gone, each placed by its own view', () => {
    move(view(120));
    expect(frame()).toBe('terrain +');
    expect(shifts()).toEqual(['translate(0px) scale(1)', 'translate(120px) scale(1)', 'translate(120px) scale(1)']);
    move(view(130));
    expect(frame()).toBe('tokens +');
    expect(shifts()).toEqual(['translate(10px) scale(1)', 'translate(10px) scale(1)', 'translate(130px) scale(1)']);
    expect(frame()).toBe('overlay');
    expect(frame()).toBe('');
    expect(controls.commitMove).toHaveBeenCalledTimes(1);
  });

  it('draws every canvas that no longer covers the map at once', () => {
    move(view(210));
    expect(frame()).toBe('terrain tokens overlay');
  });

  it('draws again where the zoom has gone too far for the pixels', () => {
    move(view(-80, -60, 1.15));
    expect(frame()).toBe('');
    // canvasShift counts from the corner: scaled about the middle, the map would jump off the fingers.
    expect(Object.values(canvases).map((c) => c.current.style.transformOrigin)).toEqual(Array(3).fill('0px 0px'));
    move(view(-120, -90, 1.25));
    expect(frame()).toBe('terrain +');
  });

  it('draws new data at once while the map moves, and what the top canvas copies with it', () => {
    move(view(40));
    expect(frame('overlay')).toBe('overlay');
    expect(frame('tokens')).toBe('tokens');
    move(view(120));
    expect(frame('overlay')).toBe('terrain tokens overlay');
  });

  it('draws at the exact view once the map rests', () => {
    move(view(40));
    frame();
    controls.movingRef.current = false;
    expect([frame(), frame(), frame(), frame()]).toEqual(['terrain +', 'tokens +', 'overlay', '']);
    expect(shifts()).toEqual(Array(3).fill('translate(0px) scale(1)'));
  });

  it('gives every canvas its turn while a held key zooms on, a resting view with each step', () => {
    const drawn = Array.from({ length: 9 }, (_, i) => {
      controls.viewRef.current = view(0, 0, 1.03 ** (i + 1));
      return frame();
    });
    expect(drawn).toEqual(Array(3).fill(['terrain +', 'tokens +', 'overlay +']).flat());
    // The last step is drawn on all three, and then no more.
    expect([frame(), frame(), frame(), frame()]).toEqual(['terrain +', 'tokens +', 'overlay', '']);
    expect(shifts()).toEqual(Array(3).fill('translate(0px) scale(1)'));
  });

  it('renders the page with every step while something stands at a point of the map', () => {
    anchoredRef.current = true;
    move(view(40));
    expect(frame()).toBe('');
    expect(controls.commitMove).toHaveBeenCalledTimes(1);
  });
});
