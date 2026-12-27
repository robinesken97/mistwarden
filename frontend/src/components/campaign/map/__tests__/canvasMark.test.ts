/** The mark that tells a canvas the browser has emptied. jsdom has no canvas, so one that keeps its first pixel's alpha stands in. */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { holdsMark, markCanvas } from '../canvasMark';

const alphas = new WeakMap<HTMLCanvasElement, number>();
/** How a pixel's alpha reads back. */
let read: (alpha: number) => number;
let contexts: boolean;
/** Canvases without pixels behind them: drawing one does nothing and throws nothing. */
const dead = new WeakSet<HTMLCanvasElement>();

beforeEach(() => {
  read = (alpha) => alpha;
  contexts = true;
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (!contexts) return null;
    const ctx = {
      fillStyle: '', save: () => undefined, restore: () => undefined, setTransform: () => undefined,
      fillRect: () => { alphas.set(this, Math.round(Number(/([\d.]+)\)$/.exec(ctx.fillStyle)![1]) * 255)); },
      clearRect: () => { alphas.set(this, 0); },
      drawImage: (from: HTMLCanvasElement) => { if (!dead.has(from)) alphas.set(this, alphas.get(from) ?? 0); },
      getImageData: () => ({ data: [0, 0, 0, read(alphas.get(this) ?? 0)] }),
    };
    return ctx as never;
  });
});
afterEach(() => { vi.restoreAllMocks(); });

const marked = () => {
  const canvas = document.createElement('canvas');
  markCanvas(canvas.getContext('2d')!);
  return canvas;
};

describe('the mark on a canvas', () => {
  it('is there until the canvas is emptied', () => {
    const canvas = marked();
    expect(holdsMark(canvas)).toBe(true);
    alphas.delete(canvas);
    expect(holdsMark(canvas)).toBe(false);
  });

  it('is gone on a canvas that draws nothing, whatever was looked at before', () => {
    const canvas = marked();
    expect(holdsMark(canvas)).toBe(true);
    dead.add(canvas);
    expect(holdsMark(canvas)).toBe(false);
    expect(holdsMark(canvas)).toBe(false);
  });

  // Safari in a private tab: noise of up to 3 steps on what is drawn, none on what is empty.
  it.each([-3, 2])('is found where the browser reads a pixel back %i steps off, and so is its loss', (noise) => {
    read = (alpha) => (alpha === 0 ? 0 : Math.max(0, alpha + noise));
    const canvas = marked();
    expect(holdsMark(canvas)).toBe(true);
    alphas.delete(canvas);
    expect(holdsMark(canvas)).toBe(false);
  });

  it.each([
    ['reads everything back as nothing', () => 0],
    ['refuses to read', () => { throw new DOMException('no', 'SecurityError'); }],
  ])('trusts the canvas where the browser %s', (_what, reads) => {
    read = reads;
    expect(holdsMark(marked())).toBe(true);
  });

  it('is not trusted where the browser gives no context to look with', () => {
    const canvas = marked();
    contexts = false;
    expect(holdsMark(canvas)).toBe(false);
  });
});
