import { describe, it, expect } from 'vitest';
import { openBeside, openRect, partFit } from '../mapCover';

const canvas = { width: 1000, height: 600 };

describe('openRect', () => {
  it('is the whole canvas while nothing lies over it', () => {
    expect(openRect(canvas, { top: 0, right: 0, bottom: 0, left: 0 })).toEqual({ x: 0, y: 0, width: 1000, height: 600 });
  });

  it('leaves out each side by its own amount', () => {
    expect(openRect(canvas, { top: 50, right: 300, bottom: 80, left: 100 })).toEqual({ x: 100, y: 50, width: 600, height: 470 });
  });

  it('keeps the whole canvas in a direction the cover leaves next to nothing of', () => {
    // A phone's full-height dock panel: the height stays, the sides still count.
    expect(openRect(canvas, { top: 40, right: 0, bottom: 590, left: 100 })).toEqual({ x: 100, y: 0, width: 900, height: 600 });
  });
});

describe('openBeside', () => {
  const card = { width: 300, height: 400 };
  const at = (width: number, height: number) => openBeside({ x: 0, y: 0, width, height }, 50, card, 10, { width: 40, height: 30, gridSize: 50 });

  it('is the room beside a card, and the room under it where the map comes out larger there', () => {
    expect(at(1400, 800)).toEqual({ x: 0, y: 0, width: 1040, height: 800 });
    expect(at(820, 1100)).toEqual({ x: 0, y: 420, width: 770, height: 680 });
  });

  it('is all there is where neither has room', () => {
    expect(at(300, 300)).toEqual({ x: 0, y: 0, width: 300, height: 300 });
  });
});

describe('partFit', () => {
  const map = { width: 40, height: 30, gridSize: 50 };
  const open = { x: 0, y: 0, width: 1440, height: 900 }, free = { ...open, width: 1000 };
  const shown = (part: typeof open, view: ReturnType<typeof partFit>) => [part.x * view.zoom + view.pan.x, (part.x + part.width) * view.zoom + view.pan.x, part.y * view.zoom + view.pan.y, (part.y + part.height) * view.zoom + view.pan.y] as const;

  it('fills the window with the map, the part itself beside the card', () => {
    const part = { x: 200, y: 400, width: 600, height: 300 };
    const view = partFit(free, open, map, part);
    expect(view.zoom).toBeCloseTo(0.72);
    expect(view.pan.x).toBeLessThanOrEqual(0);
    expect(view.pan.x + 2000 * view.zoom).toBeGreaterThanOrEqual(1440);
    const [left, right, top, bottom] = shown(part, view);
    expect(left).toBeGreaterThanOrEqual(0);
    expect(right).toBeLessThanOrEqual(1000);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(bottom).toBeLessThanOrEqual(900);
  });

  it('never puts a part at the far edge under the card, nor shows less than the whole map would', () => {
    const edge = { x: 1900, y: 700, width: 50, height: 50 };
    expect(shown(edge, partFit(free, open, map, edge))[1]).toBeLessThanOrEqual(1000);
    const all = partFit(free, open, map, { x: 0, y: 0, width: 2000, height: 1500 });
    expect(all.zoom).toBeCloseTo(0.46);
    expect(all.pan.x).toBeCloseTo(40);
  });
});
