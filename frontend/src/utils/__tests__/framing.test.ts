/**
 * The crop a token picture's framing gives, and that the canvas and CSS show
 * the same part of the picture.
 */

import { describe, it, expect } from 'vitest';
import { framingWindow, framingSourceRect, framingStyle, isDefaultFraming, tidyFraming, DEFAULT_FRAMING } from '../framing';

/** The window a framingStyle shows, read back from its percentages. */
function windowFromStyle(style: ReturnType<typeof framingStyle>) {
  const n = (v: unknown) => parseFloat(String(v)) / 100;
  const scale = n(style.width);
  return { x: -n(style.left) / scale, y: -n(style.top) / scale, size: 1 / scale };
}

describe('framingWindow', () => {
  it('shows the whole picture by default, wherever the point is', () => {
    expect(framingWindow(DEFAULT_FRAMING)).toEqual({ x: 0, y: 0, size: 1 });
    expect(framingWindow({ focusX: 0, focusY: 1, zoom: 1 })).toEqual({ x: 0, y: 0, size: 1 });
    expect(framingWindow(null)).toEqual({ x: 0, y: 0, size: 1 });
  });

  it('keeps the point in place as it zooms, like object-position', () => {
    expect(framingWindow({ focusX: 0.5, focusY: 0.5, zoom: 2 })).toEqual({ x: 0.25, y: 0.25, size: 0.5 });
    expect(framingWindow({ focusX: 0, focusY: 1, zoom: 2 })).toEqual({ x: 0, y: 0.5, size: 0.5 });
    expect(framingWindow({ focusX: 1, focusY: 0, zoom: 4 })).toEqual({ x: 0.75, y: 0, size: 0.25 });
  });

  it('never leaves the picture, whatever it is sent', () => {
    const w = framingWindow({ focusX: 7, focusY: -3, zoom: 40 });
    expect(w).toEqual({ x: 0.75, y: 0, size: 0.25 });
    expect(framingWindow({ focusX: NaN, focusY: 0.5, zoom: 0 })).toEqual({ x: 0, y: 0, size: 1 });
  });
});

describe('the canvas and CSS crops', () => {
  it('cut the same part of the picture', () => {
    for (const f of [DEFAULT_FRAMING, { focusX: 0.2, focusY: 0.8, zoom: 2.5 }, { focusX: 1, focusY: 0, zoom: 4 }]) {
      const w = framingWindow(f);
      const rect = framingSourceRect(f, 400, 200);
      expect(rect.sx / 400).toBeCloseTo(w.x);
      expect(rect.sy / 200).toBeCloseTo(w.y);
      expect(rect.sw / 400).toBeCloseTo(w.size);
      expect(rect.sh / 200).toBeCloseTo(w.size);
      const fromCss = windowFromStyle(framingStyle(f));
      expect(fromCss.x).toBeCloseTo(w.x);
      expect(fromCss.y).toBeCloseTo(w.y);
      expect(fromCss.size).toBeCloseTo(w.size);
    }
  });

  it('draws the default as the picture filling its frame', () => {
    expect(framingSourceRect(DEFAULT_FRAMING, 300, 300)).toEqual({ sx: 0, sy: 0, sw: 300, sh: 300 });
    expect(framingStyle(DEFAULT_FRAMING)).toMatchObject({ width: '100%', height: '100%', left: '0%', top: '0%' });
  });
});

describe('isDefaultFraming and tidyFraming', () => {
  it('reads zoom 1 as the whole picture, and holds values to their limits', () => {
    expect(isDefaultFraming(undefined)).toBe(true);
    expect(isDefaultFraming({ focusX: 0.1, focusY: 0.9, zoom: 1 })).toBe(true);
    expect(isDefaultFraming({ focusX: 0.5, focusY: 0.5, zoom: 1.01 })).toBe(false);
    expect(tidyFraming({ focusX: -1, focusY: 2, zoom: 9 })).toEqual({ focusX: 0, focusY: 1, zoom: 4 });
  });
});
