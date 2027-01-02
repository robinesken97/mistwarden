/**
 * useMapControls coordinate tests.
 *
 * This hook is where the map's bottom-left grid convention is created and
 * undone — every click on the canvas passes through screenToGrid, and every
 * grid-anchored piece of UI passes back through gridToScreen. It had no tests
 * before the coords refactor, which made it the riskiest place in the map for
 * an origin mistake to hide.
 *
 * Zoom/pan state is exercised only where it affects those conversions.
 */

import { describe, it, expect, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useMapControls } from '../useMapControls';

/** 20 cols × 15 rows at 50px, a common map's shape. */
const CONFIG = { gridSize: 50, mapWidth: 20, mapHeight: 15 };

function setup() {
  return renderHook(() => useMapControls(CONFIG));
}

/** To an exact zoom, as a pinch gets there. */
function zoomAt(result: { current: ReturnType<typeof useMapControls> }, value: number) {
  result.current.pinchStart();
  result.current.pinchBy(value / result.current.viewRef.current.zoom, { x: 0, y: 0 }, 0, 0);
}

describe('screenToGrid', () => {
  it('maps the TOP-LEFT pixel to the TOP grid row, not row 0', () => {
    // The convention that matters: grid Y counts up from the bottom, so the
    // top-left corner of the canvas is the highest row index.
    const { result } = setup();
    expect(result.current.screenToGrid({ x: 0, y: 0 })).toEqual({ x: 0, y: 14 });
  });

  it('maps the BOTTOM-LEFT pixel to grid Y 0', () => {
    const { result } = setup();
    // Last pixel row of a 15×50 = 750px tall map
    expect(result.current.screenToGrid({ x: 0, y: 749 })).toEqual({ x: 0, y: 0 });
  });

  it('resolves a mid-map point to its containing cell', () => {
    const { result } = setup();
    // x 175 → col 3; y 125 → top-row 2 → grid Y 12
    expect(result.current.screenToGrid({ x: 175, y: 125 })).toEqual({ x: 3, y: 12 });
  });

  it('treats a cell boundary as the start of the next cell', () => {
    const { result } = setup();
    expect(result.current.screenToGrid({ x: 49.9, y: 0 }).x).toBe(0);
    expect(result.current.screenToGrid({ x: 50, y: 0 }).x).toBe(1);
  });
});

describe('screenToGrid / gridToScreen round-trip', () => {
  it('returns the same cell after a round-trip at default view', () => {
    const { result } = setup();
    for (const cell of [{ x: 0, y: 0 }, { x: 3, y: 12 }, { x: 19, y: 14 }]) {
      const screen = result.current.gridToScreen(cell);
      expect(result.current.screenToGrid(screen)).toEqual(cell);
    }
  });

  it('survives a round-trip under zoom and pan', () => {
    const { result } = setup();
    act(() => {
      zoomAt(result, 2);
    });
    act(() => {
      result.current.startDrag({ clientX: 0, clientY: 0 } as MouseEvent);
      result.current.handleDrag({ clientX: 137, clientY: -84 } as MouseEvent);
      result.current.stopDrag();
    });

    for (const cell of [{ x: 0, y: 0 }, { x: 5, y: 9 }, { x: 19, y: 14 }]) {
      const screen = result.current.gridToScreen(cell);
      expect(result.current.screenToGrid(screen)).toEqual(cell);
    }
  });

  it('keeps grid Y 0 at the bottom of the map under zoom', () => {
    const { result } = setup();
    act(() => {
      zoomAt(result, 2);
    });
    // Bottom row must still be further down the screen than the top row.
    const bottom = result.current.gridToScreen({ x: 0, y: 0 });
    const top = result.current.gridToScreen({ x: 0, y: 14 });
    expect(bottom.y).toBeGreaterThan(top.y);
  });
});

describe('isWithinBounds', () => {
  it('accepts cells inside the map and rejects the ones past each edge', () => {
    const { result } = setup();
    expect(result.current.isWithinBounds({ x: 0, y: 0 })).toBe(true);
    expect(result.current.isWithinBounds({ x: 19, y: 14 })).toBe(true);
    expect(result.current.isWithinBounds({ x: -1, y: 0 })).toBe(false);
    expect(result.current.isWithinBounds({ x: 0, y: -1 })).toBe(false);
    expect(result.current.isWithinBounds({ x: 20, y: 0 })).toBe(false);
    expect(result.current.isWithinBounds({ x: 0, y: 15 })).toBe(false);
  });
});

describe('zoom', () => {
  it('clamps to the configured bounds', () => {
    const { result } = setup();
    act(() => { zoomAt(result, 99); });
    expect(result.current.zoom).toBe(result.current.maxZoom);
    act(() => { zoomAt(result, 0.001); });
    expect(result.current.zoom).toBe(result.current.minZoom);
  });

  it('scales the on-screen grid size', () => {
    const { result } = setup();
    act(() => { zoomAt(result, 2); });
    expect(result.current.getScaledGridSize()).toBe(100);
  });
});

/** A wheel event as the browser sends one, over a canvas at the page's corner. */
function wheel(deltaY: number, at = { x: 200, y: 100 }, deltaMode = 0, more: { deltaX?: number; ctrlKey?: boolean; metaKey?: boolean } = { ctrlKey: true }): WheelEvent {
  return { deltaX: 0, deltaY, deltaMode, clientX: at.x, clientY: at.y, ctrlKey: false, metaKey: false, ...more, preventDefault: () => {} } as unknown as WheelEvent;
}
const RECT = { left: 0, top: 0 } as DOMRect;

describe('zooming', () => {
  // The buttons zoomed about the map's corner, so the middle of the screen
  // slid away; they now zoom about the point they are given.
  it('keeps the point it is given still when a button zooms', () => {
    const { result } = setup();
    const centre = { x: 400, y: 300 };
    const before = result.current.screenToGrid(centre);
    act(() => { result.current.zoomIn(centre); });
    expect(result.current.zoom).toBeCloseTo(1.1);
    expect(result.current.screenToGrid(centre)).toEqual(before);
    act(() => { result.current.zoomOut(centre); });
    expect(result.current.screenToGrid(centre)).toEqual(before);
  });

  // Each event read the zoom of the last render, so a second notch before the
  // page drew again was lost.
  it('counts every Ctrl wheel notch, even two before the next render', () => {
    const { result } = setup();
    const handleWheel = result.current.handleWheel;
    act(() => {
      handleWheel(wheel(-100), RECT);
      handleWheel(wheel(-100), RECT);
    });
    expect(result.current.zoom).toBeCloseTo(Math.exp(0.2));
  });

  // A trackpad pinch arrives as a Ctrl wheel with small deltas: each zooms a little.
  it('zooms a pinch by how far the fingers moved, and Cmd with the wheel too', () => {
    const { result } = setup();
    act(() => { result.current.handleWheel(wheel(-5), RECT); });
    expect(result.current.zoom).toBeCloseTo(Math.exp(0.05));
    act(() => { result.current.handleWheel(wheel(3, undefined, 1, { metaKey: true }), RECT); });
    expect(result.current.zoom).toBeCloseTo(Math.exp(-0.05));
  });

  // A trackpad's two-finger scroll (and a plain mouse wheel) moves the map.
  it('pans by a wheel without Ctrl or Cmd, keeping the zoom', () => {
    const { result } = setup();
    act(() => { result.current.handleWheel(wheel(20, undefined, 0, { deltaX: 10 }), RECT); });
    expect(result.current.panOffset).toEqual({ x: -10, y: -20 });
    act(() => { result.current.handleWheel(wheel(3, undefined, 1, {}), RECT); });
    expect(result.current.panOffset).toEqual({ x: -10, y: -120 });
    expect(result.current.zoom).toBe(1);
  });
});

describe('pinching', () => {
  // Each step scales the zoom the pinch began at, so the steps never compound.
  it('zooms by the scale from the zoom the pinch began at, about the fingers', () => {
    const { result } = setup();
    const centre = { x: 400, y: 300 };
    act(() => {
      result.current.pinchStart();
      result.current.pinchBy(1.5, centre, 0, 0);
      result.current.pinchBy(2, centre, 0, 0);
    });
    expect(result.current.zoom).toBe(2);
    expect(result.current.panOffset).toEqual({ x: -400, y: -300 });
  });

  // Zooming about the new centre before moving the pan drifted the map out
  // from under the fingers by the centre's move times the zoom's change.
  it('keeps the map under the fingers while their centre moves as they spread', () => {
    const { result } = setup();
    act(() => {
      result.current.pinchStart();
      result.current.pinchBy(2, { x: 110, y: 100 }, 10, 0);
      result.current.pinchBy(3, { x: 130, y: 120 }, 20, 20);
    });
    // Map pixel (100, 100) began under (100, 100), and is under the centre now.
    const { zoom, panOffset } = result.current;
    expect({ x: (130 - panOffset.x) / zoom, y: (120 - panOffset.y) / zoom }).toEqual({ x: 100, y: 100 });
  });

  it('stays within the zoom bounds, as the wheel does', () => {
    const { result } = setup();
    act(() => {
      result.current.pinchStart();
      result.current.pinchBy(10, { x: 0, y: 0 }, 0, 0);
    });
    expect(result.current.zoom).toBe(result.current.maxZoom);
    act(() => { result.current.pinchBy(0.01, { x: 0, y: 0 }, 0, 0); });
    expect(result.current.zoom).toBe(result.current.minZoom);
  });
});

// The keyboard pans a selected token back into sight.
describe('a zoom floor that rose over the view', () => {
  it('is not zoomed in to by zooming out, only by zooming in', () => {
    const { result, rerender } = renderHook(
      ({ minZoom }) => useMapControls({ ...CONFIG, minZoom }),
      { initialProps: { minZoom: 0.02 } }
    );
    act(() => { zoomAt(result, 0.02); });
    rerender({ minZoom: 0.05 });

    act(() => { result.current.zoomOut(); });
    expect(result.current.zoom).toBe(0.02);

    // A pinch outwards, and two fingers that only pan.
    act(() => { result.current.pinchStart(); });
    act(() => { result.current.pinchBy(0.8, { x: 0, y: 0 }, 0, 0); });
    act(() => { result.current.pinchBy(1, { x: 0, y: 0 }, 10, 0); });
    expect(result.current.zoom).toBe(0.02);

    act(() => { result.current.zoomIn(); });
    expect(result.current.zoom).toBe(0.05);
  });
});

describe('panning by an amount', () => {
  it('moves the view by that many canvas pixels, keeping the zoom', () => {
    const { result } = setup();
    act(() => result.current.zoomIn());
    act(() => result.current.panBy(30, -20));

    expect(result.current.panOffset).toEqual({ x: 30, y: -20 });
    expect(result.current.zoom).toBeCloseTo(1.1);
  });

  it('adds up two pans made before the next render', () => {
    const { result } = setup();
    act(() => {
      result.current.panBy(10, 0);
      result.current.panBy(5, 5);
    });

    expect(result.current.panOffset).toEqual({ x: 15, y: 5 });
  });
});

describe('fitting the map', () => {
  // 20 × 15 squares at 50 px: a 1000 × 750 px map, wider than tall.
  const fitted = (width: number, height: number, fill?: boolean, config = CONFIG, focus?: { x: number; y: number }) => {
    const { result } = renderHook(() => useMapControls({ ...config, minZoom: 0.1, maxZoom: 3 }));
    act(() => result.current.fitToScreen(width, height, fill, focus));
    return { zoom: result.current.zoom, pan: result.current.panOffset };
  };

  it('shows the whole map, centred, by default', () => {
    expect(fitted(1200, 800).zoom).toBeCloseTo(0.96);
    // On a phone the whole of a wide map is a strip across its middle.
    expect(fitted(390, 700).zoom).toBeCloseTo(0.351);
  });

  it('fills a phone held upright to its height, the middle of the map on screen', () => {
    const { zoom, pan } = fitted(390, 700, true);
    expect(zoom).toBeCloseTo(0.84); // 630 of 750 px
    expect(pan.x).toBeCloseTo((390 - 1000 * 0.84) / 2);
    expect(pan.y).toBeCloseTo((700 - 750 * 0.84) / 2);
  });

  it('fills a phone on its side to its width', () => {
    expect(fitted(844, 300, true).zoom).toBeCloseTo((844 * 0.9) / 1000);
  });

  it('zooms a long thin map no more than three times its whole-map fit', () => {
    const corridor = { gridSize: 50, mapWidth: 60, mapHeight: 4 };
    const whole = fitted(390, 700, false, corridor).zoom;
    expect(fitted(390, 700, true, corridor).zoom).toBeCloseTo(whole * 3);
  });

  // A player's own token: the filling fit centres on it where the map
  // overfills the canvas, its edge never coming inside the canvas's.
  describe('round a focus', () => {
    // At 0.84 the map is 840 by 630 px on a 390 by 700 canvas.
    const zoom = 0.84;

    it('centres on a token in the middle of the overfilled side', () => {
      const { pan } = fitted(390, 700, true, CONFIG, { x: 400, y: 100 });
      expect(pan.x).toBeCloseTo(195 - 400 * zoom);
      // The height is fitted, not overfilled: it stays centred.
      expect(pan.y).toBeCloseTo((700 - 750 * zoom) / 2);
    });

    it('stops at the map edge for a token near it', () => {
      expect(fitted(390, 700, true, CONFIG, { x: 75, y: 375 }).pan.x).toBeCloseTo(0);
      expect(fitted(390, 700, true, CONFIG, { x: 990, y: 375 }).pan.x).toBeCloseTo(390 - 1000 * zoom);
    });

    it('is left alone by the whole-map fit', () => {
      expect(fitted(390, 700, false, CONFIG, { x: 75, y: 375 }).pan).toEqual(fitted(390, 700, false).pan);
    });
  });
});

describe('a gesture with onMove', () => {
  function moving() {
    const onMove = vi.fn();
    const renders = { n: 0 };
    const hook = renderHook(() => { renders.n += 1; return useMapControls({ ...CONFIG, onMove }); });
    return { onMove, renders, result: hook.result };
  }

  it('renders many steps once, at the last one, when the frame commits', () => {
    const { onMove, renders, result } = moving();
    const before = renders.n;
    act(() => {
      result.current.startDrag({ clientX: 0, clientY: 0 });
      result.current.handleDrag({ clientX: 10, clientY: 5 });
      result.current.handleDrag({ clientX: 30, clientY: 20 });
    });
    expect(onMove).toHaveBeenCalledTimes(2);
    expect(renders.n).toBe(before);
    act(() => result.current.commitMove());
    expect(result.current.panOffset).toEqual({ x: 30, y: 20 });
    expect(renders.n).toBe(before + 1);
    act(() => result.current.commitMove());
    expect(renders.n).toBe(before + 1);
  });

  it('works from the waiting view when a button zooms before the frame, and leaves nothing waiting', () => {
    const { result } = moving();
    act(() => {
      result.current.pinchStart();
      result.current.pinchBy(2, { x: 0, y: 0 }, 40, 0);
      result.current.zoomIn({ x: 80, y: 0 });
    });
    expect(result.current.zoom).toBeCloseTo(2.2);
    expect(result.current.panOffset.x).toBeCloseTo(80);
    act(() => result.current.commitMove());
    expect(result.current.zoom).toBeCloseTo(2.2);
  });

  it('settles at the end of a drag without waiting for a frame', () => {
    const { result } = moving();
    act(() => {
      result.current.startDrag({ clientX: 0, clientY: 0 });
      result.current.handleDrag({ clientX: 10, clientY: 0 });
      result.current.stopDrag();
    });
    expect(result.current.panOffset).toEqual({ x: 10, y: 0 });
  });

  it('a fit during a gesture wins over the step that waits', () => {
    const { result } = moving();
    act(() => {
      result.current.startDrag({ clientX: 0, clientY: 0 });
      result.current.handleDrag({ clientX: 500, clientY: 0 });
      result.current.fitToScreen(1000, 750);
    });
    const fitted = result.current.panOffset;
    act(() => result.current.commitMove());
    expect(result.current.panOffset).toEqual(fitted);
    expect(fitted.x).toBeCloseTo(50);
  });
});

describe('the view at rest', () => {
  it('counts as moving until it has held still, then renders where it came to', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useMapControls({ ...CONFIG, onMove: () => undefined }));
    act(() => { result.current.pinchStart(); result.current.pinchBy(2, { x: 0, y: 0 }, 0, 0); });
    act(() => result.current.commitMove());
    expect(result.current.zoom).toBe(2);
    expect(result.current.movingRef.current).toBe(true);
    act(() => { vi.advanceTimersByTime(100); result.current.pinchBy(2.2, { x: 0, y: 0 }, 0, 0); vi.advanceTimersByTime(100); });
    expect(result.current.zoom).toBe(2);
    expect(result.current.movingRef.current).toBe(true);
    act(() => { vi.advanceTimersByTime(30); });
    expect(result.current.zoom).toBeCloseTo(2.2);
    expect(result.current.movingRef.current).toBe(false);
    vi.useRealTimers();
  });
});

describe('bringIntoView', () => {
  const area = { x: 100, y: 50, width: 300, height: 300 };

  it('leaves the view alone where the part is in the area already', () => {
    const { result } = setup();
    act(() => result.current.bringIntoView({ x: 150, y: 100, width: 100, height: 100 }, area));
    expect(result.current.viewRef.current).toMatchObject({ zoom: 1, pan: { x: 0, y: 0 } });
  });

  it('moves a part outside it no further than its edge, and zooms out only as far as it needs', () => {
    const { result } = setup();
    act(() => result.current.bringIntoView({ x: 0, y: 0, width: 100, height: 100 }, area));
    expect(result.current.viewRef.current).toMatchObject({ zoom: 1, pan: { x: 100, y: 50 } });
    act(() => result.current.bringIntoView({ x: 0, y: 0, width: 600, height: 100 }, area));
    expect(result.current.viewRef.current).toMatchObject({ zoom: 0.5, pan: { x: 100, y: 125 } });
  });
});
