// Added for Mistwarden on 2026-12-05.
import { describe, it, expect } from 'vitest';
import { MAX_CANVAS_PIXELS, pageAt, pagesToRender, renderScale } from '../pdfPages';

describe('renderScale', () => {
  it('draws at the screen scale times the pixel ratio when that fits', () => {
    // A4 fitted to 600 CSS px on a 2x screen: about 1.4 MP.
    const css = 600 / 595;
    expect(renderScale(595, 842, css, 2)).toBeCloseTo(css * 2);
  });

  it('holds a page to about 4 MP', () => {
    // Zoomed to 3 on a 2x screen, A4 would be about 18 MP.
    const scale = renderScale(595, 842, 3, 2);
    const pixels = 595 * scale * 842 * scale;
    expect(pixels).toBeLessThanOrEqual(MAX_CANVAS_PIXELS + 1);
    expect(pixels).toBeGreaterThan(MAX_CANVAS_PIXELS * 0.99);
  });

  it('treats a missing pixel ratio as 1', () => {
    expect(renderScale(100, 100, 1.5, 0)).toBe(1.5);
  });
});

describe('pagesToRender', () => {
  it('is the page in view and its neighbours, in view first', () => {
    expect(pagesToRender(5, 10)).toEqual([5, 6, 4]);
  });

  it('stays inside the document', () => {
    expect(pagesToRender(1, 10)).toEqual([1, 2]);
    expect(pagesToRender(10, 10)).toEqual([10, 9]);
    expect(pagesToRender(1, 1)).toEqual([1]);
  });
});

describe('pageAt', () => {
  const tops = [0, 1000, 2000, 3000];
  it('is the last page whose top is above the middle of the view', () => {
    expect(pageAt(tops, 0, 800)).toBe(1);
    expect(pageAt(tops, 700, 800)).toBe(2);
    expect(pageAt(tops, 2900, 800)).toBe(4);
  });
});
