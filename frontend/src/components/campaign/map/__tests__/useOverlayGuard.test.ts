/** The map without its fog: hidden while the overlay's canvas does not hold what is drawn on it. jsdom has no canvas, so its contexts are stood in for. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useOverlayGuard } from '../useOverlayGuard';

/** What a pixel of the overlay reads back as; null: the browser gives no context at all. */
let alpha: number | null;
let probes: number;
let pixel: number;
const markDirty = vi.fn();
const onLost = vi.fn();
const onLook = vi.fn();
const canvas = () => ({ current: document.createElement('canvas') });
let overlayRef: { current: HTMLCanvasElement };
let below: { current: HTMLCanvasElement }[];

beforeEach(() => {
  vi.useFakeTimers();
  alpha = 255;
  probes = 0;
  markDirty.mockClear();
  onLost.mockClear();
  onLook.mockClear();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (alpha === null) return null;
    const own = this === overlayRef.current;
    return {
      canvas: this, save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(),
      // The pixel it is looked at by holds what is put on it, whatever the overlay does.
      fillRect: () => { if (!own) pixel = 8; },
      clearRect: () => { pixel = 0; },
      drawImage: () => { probes++; pixel = alpha!; },
      getImageData: () => ({ data: [0, 0, 0, pixel] }),
    } as never;
  });
  overlayRef = canvas();
  below = [canvas(), canvas()];
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const guard = (guarded = true) => renderHook(() => useOverlayGuard({ overlayRef, belowRefs: below, guarded, markDirty, onLost, onLook })).result.current.checkOverlay;
const hidden = () => below.map((c) => c.current.style.visibility === 'hidden');

describe('the overlay guard', () => {
  it.each([['takes every draw and shows nothing', 0], ['has no context', null]])('hides what lies below a canvas that %s, and shows it once it holds again', (_what, broken) => {
    const check = guard();
    alpha = broken;
    check();
    expect(hidden()).toEqual([true, true]);
    expect(onLost).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(500);
    expect(markDirty).toHaveBeenCalledWith('terrain', 'tokens', 'overlay');
    check();
    expect(hidden()).toEqual([true, true]);
    alpha = 255;
    check();
    expect(hidden()).toEqual([false, false]);
  });

  it('looks once a second, at each size, and whenever the page comes back to the front', () => {
    const check = guard();
    check();
    check();
    expect(probes).toBe(1);
    // By itself, so the draw after it has no need to.
    vi.advanceTimersByTime(1000);
    check();
    expect(probes).toBe(2);
    expect(onLook).toHaveBeenCalledTimes(2);

    const comesBack = [
      () => { overlayRef.current.width = 900; },
      () => document.dispatchEvent(new Event('visibilitychange')),
      () => window.dispatchEvent(new Event('pageshow')),
      () => window.dispatchEvent(new Event('focus')),
    ];
    comesBack.forEach((event, i) => {
      event();
      check();
      expect(probes).toBe(3 + i);
      // The darkness's own canvases are looked at with it.
      expect(onLook).toHaveBeenCalledTimes(3 + i);
    });
    expect(markDirty).toHaveBeenCalledTimes(3);
  });

  it('hides the map and draws again when the overlay is emptied while nothing is drawn', () => {
    const check = guard();
    check();
    alpha = 0;
    vi.advanceTimersByTime(1000);
    expect(hidden()).toEqual([true, true]);
    expect(markDirty).toHaveBeenCalledWith('terrain', 'tokens', 'overlay');
    alpha = 255;
    check();
    expect(hidden()).toEqual([false, false]);
  });

  it('takes no look while the page is in the background', () => {
    guard()();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    alpha = 0;
    vi.advanceTimersByTime(3000);
    expect(probes).toBe(1);
    expect(hidden()).toEqual([false, false]);
  });

  it('tries again by itself after its context is lost', () => {
    guard()();
    overlayRef.current.dispatchEvent(new Event('contextlost'));
    expect(hidden()).toEqual([true, true]);
    expect(markDirty).not.toHaveBeenCalled();
    vi.advanceTimersByTime(500);
    expect(markDirty).toHaveBeenCalledWith('terrain', 'tokens', 'overlay');
  });

  it('leaves the GM the map', () => {
    alpha = 0;
    guard(false)();
    expect(hidden()).toEqual([false, false]);
  });
});
