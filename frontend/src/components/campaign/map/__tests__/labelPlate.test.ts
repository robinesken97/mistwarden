// Added for Mistwarden on 2026-12-05.
import { describe, expect, it, vi } from 'vitest';
import { drawLabelPlate, plateAside, plateHeight } from '../namePlates';

/** A context that measures every character as 6 units and records the pill and the text. */
function ctx() {
  const pills: number[][] = [];
  const texts: Array<{ text: string; x: number; y: number }> = [];
  const c = {
    font: '', fillStyle: '', strokeStyle: '', lineWidth: 1, textAlign: '', textBaseline: '',
    save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), fill: vi.fn(), stroke: vi.fn(), arc: vi.fn(), rect: vi.fn(),
    roundRect: (...args: number[]) => pills.push(args),
    measureText: (t: string) => ({ width: t.length * 6, actualBoundingBoxAscent: 0 }),
    fillText: (text: string, x: number, y: number) => texts.push({ text, x, y }),
  };
  return { c: c as unknown as CanvasRenderingContext2D, pills, texts };
}

describe('drawLabelPlate', () => {
  it('centres a pill on x and cy, the text inside its padding', () => {
    const { c, pills, texts } = ctx();
    const w = drawLabelPlate(c, 'Cube', 100, 50, 12, 1);
    expect(w).toBe(24 + 18);
    // The drop, then the plate itself; both pills, a radius of half the height.
    const [, plate] = pills;
    expect(plate).toEqual([100 - w / 2, 50 - plateHeight(12) / 2, w, plateHeight(12), plateHeight(12) / 2]);
    expect(texts[0]?.x).toBe(100 - w / 2 + 9);
  });

  it('makes room for the accent dot and starts at x when aligned left', () => {
    const { c, pills, texts } = ctx();
    const w = drawLabelPlate(c, 'Cube', 10, 50, 12, 1, { align: 'left', accent: 'red' });
    expect(w).toBe(24 + 18 + 6 + 12 * 0.45);
    expect(pills[1]?.[0]).toBe(10);
    expect(texts[0]?.x).toBeCloseTo(10 + 9 + 6 + 12 * 0.45);
  });
});

describe('plateAside', () => {
  const view = { x: 0, y: 0, w: 400, h: 600 }, card = { x: 0, y: 400, w: 400, h: 200 }, rail = { x: 340, y: 100, w: 52, h: 200 };
  const aside = (x: number, y: number) => plateAside({ x: x - 50, y: y + 10, w: 100, h: 22 }, { x, y }, view, [rail, card]);

  it('moves a name off the edge and off the rail, and leaves one that has room', () => {
    expect(aside(200, 50)).toBe(0);
    expect(aside(20, 50)).toBe(38);
    expect(aside(320, 150)).toBe(332 - 370);
  });

  it('leaves off the name of what lies under the card or the rail, and one the card would cut', () => {
    expect(aside(200, 450)).toBeNull();
    expect(aside(360, 150)).toBeNull();
    expect(aside(200, 385)).toBeNull();
    expect(aside(-10, 50)).toBeNull();
  });
});
