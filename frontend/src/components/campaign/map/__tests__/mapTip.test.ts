// Added for Mistwarden on 2026-12-14.
import { describe, expect, it, vi } from 'vitest';
import { drawMapTip, mapTipBox } from '../mapTip';

/** A context that measures every character as 6 units and records the boxes, the border colour and the text. */
function ctx() {
  const boxes: number[][] = [];
  const texts: Array<{ text: string; x: number; y: number }> = [];
  const strokes: string[] = [];
  const c = {
    font: '', fillStyle: '', strokeStyle: '', lineWidth: 1, textAlign: '', textBaseline: '',
    save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), fill: vi.fn(), rect: vi.fn(),
    stroke() { strokes.push(this.strokeStyle); },
    roundRect: (...args: number[]) => boxes.push(args),
    measureText: (t: string) => ({ width: t.length * 6, actualBoundingBoxAscent: 0 }),
    fillText: (text: string, x: number, y: number) => texts.push({ text, x, y }),
  };
  return { c: c as unknown as CanvasRenderingContext2D, boxes, texts, strokes };
}

describe('drawMapTip', () => {
  it('centres an 18 px tip on x and cy for 11 px text, the words 8 px in, radius 8', () => {
    const { c, boxes, texts, strokes } = ctx();
    const w = drawMapTip(c, 'Fog', 100, 50, 11, 1);
    expect(w).toBe(18 + 16);
    // The drop 3 px under it, then the tip itself.
    expect(boxes[0]).toEqual([100 - w / 2, 50 - 9 + 3, w, 18, 8]);
    expect(boxes[1]).toEqual([100 - w / 2, 50 - 9, w, 18, 8]);
    expect(texts[0]?.x).toBe(100 - w / 2 + 8);
    expect(strokes).toEqual(['rgba(236, 235, 232, 0.2)']);
  });

  it('takes a dot before the words, the tip wider by it', () => {
    const { c, texts } = ctx();
    const arc = vi.fn();
    Object.assign(c, { arc });
    const w = drawMapTip(c, 'Fog', 100, 50, 11, 1, { dot: '#a855f7' });
    expect(w).toBe(18 + 16 + 11);
    expect(arc).toHaveBeenCalledWith(100 - w / 2 + 8 + 3, 50, 3, 0, Math.PI * 2);
    expect(texts[0]?.x).toBe(100 - w / 2 + 8 + 11);
  });

  it('grows to 24 px with 10 px padding from 13 px on screen, at any zoom, and borders in its tone', () => {
    expect(mapTipBox(13, 1)).toEqual({ height: 24, padX: 10 });
    expect(mapTipBox(6.5, 0.5)).toEqual({ height: 12, padX: 5 });
    expect(mapTipBox(5.5, 0.5)).toEqual({ height: 9, padX: 4 });
    const { c, boxes, strokes } = ctx();
    drawMapTip(c, '15 ft', 10, 50, 13, 1, { align: 'left', tone: 'danger' });
    expect(boxes[1]?.[0]).toBe(10);
    expect(strokes).toEqual(['rgb(224, 152, 148)']);
  });

  it('takes its words, and border from the theme, so a light plate never carries pale words', () => {
    const root = document.documentElement;
    root.style.setProperty('--rgb-ink', '28 25 23');
    root.style.setProperty('--rgb-danger-ink', '160 30 30');
    try {
      const { c, strokes } = ctx();
      const fills: string[] = [];
      Object.defineProperty(c, 'fillStyle', { set: (v: string) => fills.push(v), get: () => '' });
      drawMapTip(c, 'Fog', 100, 50, 11, 1);
      drawMapTip(c, '15 ft', 100, 50, 11, 1, { tone: 'danger' });
      expect(fills).toContain('rgb(28, 25, 23)');
      expect(fills).not.toContain('rgb(236, 235, 232)');
      expect(strokes).toEqual(['rgba(28, 25, 23, 0.2)', 'rgb(160, 30, 30)']);
    } finally {
      root.style.removeProperty('--rgb-ink');
      root.style.removeProperty('--rgb-danger-ink');
    }
  });
});
