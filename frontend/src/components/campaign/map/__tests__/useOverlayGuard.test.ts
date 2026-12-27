/** The map without its fog: hidden while the overlay's canvas does not hold what is drawn on it. jsdom has no canvas, so its contexts are stood in for. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useOverlayGuard } from '../useOverlayGuard';

/** What a pixel put on the overlay reads back as; null: the browser gives no context at all. */
let alpha: number | null;
let probes: number;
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
    return {
      canvas: this, save: vi.fn(), restore: vi.fn(), setTransform: vi.fn(), fillRect: vi.fn(), drawImage: vi.fn(),
      getImageData: () => { probes++; return { data: [0, 0, 0, alpha] }; },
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
    vi.advanceTimersByTime(1000);
    check();
    expect(probes).toBe(2);
    expect(onLook).toHaveBeenCalledTimes(1);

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
      expect(onLook).toHaveBeenCalledTimes(2 + i);
    });
    expect(markDirty).toHaveBeenCalledTimes(3);
  });

  it('leaves the GM the map', () => {
    alpha = 0;
    guard(false)();
    expect(hidden()).toEqual([false, false]);
  });
});
